import { ageStatus } from '../public/monitor.mjs'

// https://mcp.jin10.com/app/doc.html documents tool names and response bodies.
// Request fields come from the authenticated tools/list, never from a guessed URL.
const endpoint = 'https://mcp.jin10.com/mcp'
const versions = ['2025-11-25', '2025-06-18', '2025-03-26']
const gold = 'XAUUSD'
const unavailable = () => Error('金十 MCP 暂不可用')

async function rpcMessage(response, id) {
  const type = response.headers.get('content-type')?.split(';')[0].trim()
  if (type === 'application/json') return response.json()
  if (type !== 'text/event-stream') throw unavailable()
  // Streamable HTTP can send progress notifications and keep the connection open.
  // Stop reading immediately when the reply with our request ID arrives.
  let pending = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    pending += chunk
    if (pending.length > 2_000_000) throw unavailable()
    const events = pending.split(/\r?\n\r?\n/)
    pending = events.pop()
    for (const event of events) {
      const data = event.split(/\r?\n/).filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).trimStart()).join('\n')
      if (!data.trim()) continue
      const message = JSON.parse(data)
      if (message.id === id) return message
    }
  }
  throw unavailable()
}

function argumentsFor(name, schema) {
  if (schema?.type !== 'object') throw unavailable()
  const props = schema.properties ?? {}
  const args = {}
  if (name === 'get_quote') {
    const fields = Object.entries(props).filter(([key, prop]) =>
      /^(?:code|symbol|instrument_code|symbol_code)$/i.test(key) ||
      prop.enum?.includes(gold) || prop.examples?.includes(gold) || /\bXAUUSD\b/i.test(prop.description))
    if (fields.length !== 1) throw unavailable()
    const [key, prop] = fields[0]
    if (prop.type !== 'string' || (prop.enum && !prop.enum.includes(gold))) throw unavailable()
    args[key] = gold
  }
  for (const key of schema.required ?? []) {
    if (Object.hasOwn(args, key)) continue
    const field = props[key]
    if (!field || !/^[a-z][a-z0-9_]*$/i.test(key)) throw unavailable()
    if (['number', 'boolean', 'string'].includes(typeof field.default)) args[key] = field.default
    else if (name === 'list_flash' && key === 'limit' && ['integer', 'number'].includes(field.type) &&
      (field.minimum ?? 1) <= 20 && (field.maximum ?? 20) >= 20) args[key] = 20
    else throw unavailable()
  }
  return args
}

function timestamp(time) {
  return typeof time === 'string' && /T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(time)
    ? Date.parse(time) : NaN
}

function quoteData(data, received) {
  if (data.code !== gold || /期货|ETF|定盘|COMEX/i.test(data.name) ||
      !['number', 'string'].includes(typeof data.close) || !/^\d+(?:\.\d+)?$/.test(data.close)) throw unavailable()
  const q = { ts: timestamp(data.time), received, price: Number(data.close), source: '金十 MCP' }
  if (!(q.price > 0) || !Number.isFinite(q.price) || ageStatus(q, received) !== 'fresh') throw unavailable()
  return q
}

function flashData(data, now) {
  const rows = []
  for (const item of data.items) {
    const ts = timestamp(item.time)
    const title = item.title?.trim() || item.content?.trim()
    if (!title || !Number.isFinite(ts) || ts > now || !/^\d+$/.test(item.id)) continue
    if (item.url !== 'https://flash.jin10.com/detail/' + item.id) continue
    rows.push({ ts, title, url: item.url })
  }
  if (!rows.some(row => now - row.ts < 7200000)) throw unavailable()
  return rows
}

// A caller's short quote deadline must not abort the shared handshake for news,
// and a quote awaiting that handshake must still fall back on its own deadline.
async function waitForSession(ready, signal) {
  signal.throwIfAborted()
  let cancel
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(unavailable())
    signal.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([ready, stopped])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

export function createJin10({ token = process.env.JIN10_MCP_TOKEN, request = fetch, now = Date.now } = {}) {
  const enabled = Boolean(token?.trim())
  let serial = 0, session, ready, blockedUntil = 0
  const retryAt = new Map()

  async function send(method, params, signal) {
    const active = session
    const notification = method === 'notifications/initialized'
    const id = notification ? undefined : ++serial
    const headers = {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      Authorization: 'Bearer ' + token.trim()
    }
    if (session?.id) headers['Mcp-Session-Id'] = session.id
    if (session?.protocol) headers['MCP-Protocol-Version'] = session.protocol
    const res = await request(endpoint, {
      method: 'POST', redirect: 'error', headers, signal,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
    })
    if (!res.ok || notification) {
      await res.body?.cancel()
      if (res.ok) return
      if (res.status === 401 || res.status === 403) blockedUntil = Math.max(blockedUntil, now() + 900000)
      if (res.status === 429) {
        const retry = res.headers.get('retry-after')
        const until = /^\d+$/.test(retry) ? now() + Number(retry) * 1000 : Date.parse(retry)
        blockedUntil = Math.max(blockedUntil, now() + 60000, until || 0)
      }
      if (active === session && [401, 403, 404].includes(res.status)) ready = undefined
      throw unavailable()
    }
    const message = await rpcMessage(res, id)
    // Re-read tools after an API/schema change. Never replay a failed call here,
    // or invalidate a newer session because of a late reply from the old one.
    if (active === session && method === 'tools/call' && message.id === id &&
        [-32601, -32602].includes(message.error?.code)) ready = undefined
    if (message.jsonrpc !== '2.0' || message.id !== id || message.error || !message.result) throw unavailable()
    if (method === 'initialize') {
      const protocol = message.result.protocolVersion
      if (!versions.includes(protocol) || !message.result.capabilities?.tools) throw unavailable()
      session = { protocol, id: res.headers.get('mcp-session-id') }
    }
    return message.result
  }

  async function discover(signal) {
    session = undefined
    await send('initialize', {
      protocolVersion: versions[0], capabilities: {}, clientInfo: { name: 'local-macro-monitor', version: '1.0' }
    }, signal)
    await send('notifications/initialized', undefined, signal)
    const schemas = new Map()
    let cursor
    for (let page = 0; page < 5; page++) {
      const result = await send('tools/list', { cursor }, signal)
      for (const tool of result.tools) {
        if (['get_quote', 'list_flash'].includes(tool.name)) schemas.set(tool.name, tool.inputSchema)
      }
      cursor = result.nextCursor
      if (!cursor || schemas.size === 2) break
    }
    return schemas
  }

  async function call(name, parse, cancel) {
    if (!enabled || now() < blockedUntil || now() < retryAt.get(name) || cancel?.aborted) throw unavailable()
    const timeout = AbortSignal.timeout(8000)
    const signal = cancel ? AbortSignal.any([cancel, timeout]) : timeout
    try {
      // Quotes and news generally start together. Negotiate one session for both.
      ready ??= discover(AbortSignal.timeout(8000)).catch(() => { ready = undefined; throw unavailable() })
      const schemas = await waitForSession(ready, signal)
      signal.throwIfAborted()
      const args = argumentsFor(name, schemas.get(name))
      const sessionId = session?.id
      const result = await send('tools/call', { name, arguments: args }, signal)
      if (result.isError) throw unavailable()
      const body = result.structuredContent ?? JSON.parse(result.content.find(part => part.type === 'text').text)
      if (body.status !== 200 || !body.data) throw unavailable()
      const payload = JSON.stringify(body.data)
      if (payload.includes(token.trim()) || (sessionId && payload.includes(sessionId))) throw unavailable()
      return parse(body.data, now())
    } catch {
      if (!cancel?.aborted) retryAt.set(name, now() + 60000)
      // Never forward server error text, credentials, or RPC session IDs to clients.
      throw unavailable()
    }
  }

  return {
    enabled,
    quote: signal => call('get_quote', quoteData, signal),
    flashes: signal => call('list_flash', flashData, signal)
  }
}
