import test from 'node:test'
import assert from 'node:assert/strict'
import { createJin10 } from '../lib/jin10.mjs'
import { fetchNews } from '../lib/news.mjs'
import { createQuoteSource } from '../lib/quote-source.mjs'

// Entirely offline. Never read a production token or contact the provider.
const clock = Date.parse('2026-12-14T12:00:00Z')
const dummy = 'offline-placeholder'
const quote = { code: 'XAUUSD', name: '现货黄金', time: '2026-12-14T19:59:59+08:00', close: '3100.25' }
const flash = {
  id: '101', title: '', content: '【美国公布最新非农就业数据】更多正文。',
  time: '2026-12-14T19:57:01+08:00', url: 'https://flash.jin10.com/detail/101'
}
const quoteTool = { name: 'get_quote', inputSchema: { type: 'object', required: ['code'], properties: { code: { type: 'string' } } } }
const flashTool = { name: 'list_flash', inputSchema: { type: 'object', properties: { limit: { type: 'integer' } } } }

function fake({ tools = [quoteTool, flashTool], handle, now = () => clock, handshake } = {}) {
  const sent = []
  async function request(url, options) {
    const message = JSON.parse(options.body)
    sent.push({ url, options, ...message })
    const reply = result => ({ jsonrpc: '2.0', id: message.id, result })
    if (message.method === 'initialize') {
      if (handshake) await handshake
      options.signal.throwIfAborted()
      return Response.json(reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} } }),
        { headers: { 'mcp-session-id': 'test-session' } })
    }
    if (message.method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (message.method === 'tools/list') return Response.json(reply({ tools }))
    if (message.method !== 'tools/call') throw Error('Unexpected RPC')
    if (handle) return handle(message, reply)
    if (message.params.name === 'list_flash') {
      return Response.json(reply({ structuredContent: { status: 200, data: { items: [flash] } } }))
    }
    const answer = reply({ content: [{ type: 'text', text: JSON.stringify({ status: 200, data: quote }) }] })
    const body = ': keepalive\r\n\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\n' +
      'event: message\r\ndata: ' + JSON.stringify(answer) + '\r\n\r\n'
    return new Response(body, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } })
  }
  return { sent, client: createJin10({ token: dummy, request, now }) }
}

test('未配置授权时保持关闭，绝不调用 MCP 或返回示例行情', async () => {
  let requests = 0
  const client = createJin10({ token: '', request: () => { requests++ } })
  assert.equal(client.enabled, false)
  await assert.rejects(client.quote())
  await assert.rejects(client.flashes())
  assert.equal(requests, 0)
})

test('并发授权行情和快讯共享一次握手，协商协议并解析 SSE 文本及 JSON 结构化回复', async () => {
  const { client, sent } = fake()
  const [q, rows] = await Promise.all([client.quote(), client.flashes()])
  assert.deepEqual(q, { price: 3100.25, ts: clock - 1000, received: clock, source: '金十 MCP' })
  assert.deepEqual(rows, [{ ts: clock - 179000, title: flash.content, url: flash.url }])
  assert.deepEqual(sent.map(r => r.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'tools/call'])
  assert.ok(sent.every(r => r.url === 'https://mcp.jin10.com/mcp' && r.options.method === 'POST' && r.options.redirect === 'error'))
  assert.ok(sent.every(r => r.options.headers.Authorization === 'Bearer ' + dummy))
  assert.ok(sent.every(r => !r.options.body.includes(dummy)))
  assert.ok(sent.slice(1).every(r => r.options.headers['MCP-Protocol-Version'] === '2025-06-18' &&
    r.options.headers['Mcp-Session-Id'] === 'test-session'))
  assert.equal(sent[1].id, undefined)
  assert.deepEqual(sent[3].params, { name: 'get_quote', arguments: { code: 'XAUUSD' } })
  assert.deepEqual(sent[4].params, { name: 'list_flash', arguments: {} })
})

test('仅按 tools/list 公布的入参调用，未知必填参数或不支持 XAUUSD 时拒绝请求', async () => {
  const { client, sent } = fake({ tools: [
    { name: 'get_quote', inputSchema: { type: 'object', properties: { symbol: { type: 'string', enum: ['GC'] } } } },
    { name: 'list_flash', inputSchema: { type: 'object', required: ['unknown'] } }
  ] })
  await assert.rejects(client.quote())
  await assert.rejects(client.flashes())
  assert.equal(sent.some(r => r.method === 'tools/call'), false)
})

test('报价超时独立回退，快讯可继续握手，下一次报价可复用成功的会话', async () => {
  const pending = Promise.withResolvers()
  const { client, sent } = fake({ handshake: pending.promise })
  const stop = new AbortController()
  const q = client.quote(stop.signal)
  const news = client.flashes()
  stop.abort()
  await assert.rejects(q)
  pending.resolve()
  assert.equal((await news).length, 1)
  assert.equal((await client.quote()).price, 3100.25)
  assert.equal(sent.filter(r => r.method === 'initialize').length, 1)
})

test('拒绝错品种、延迟五秒、未来时间、缺时区及非正价格，允许调用者回到原有来源', async () => {
  for (const invalid of [
    { code: 'GC' }, { name: '黄金期货' }, { close: '0' }, { close: 'NaN' }, { close: ['3100.25'] },
    { time: '2026-12-14T19:59:55+08:00' }, { time: '2026-12-14T20:00:08+08:00' }, { time: '2026-12-14T12:00:00' }
  ]) {
    const { client } = fake({ handle: (_, reply) =>
      Response.json(reply({ structuredContent: { status: 200, data: { ...quote, ...invalid } } })) })
    const fallback = { ts: clock - 100, received: clock, bid: 3050, ask: 3052 }
    const choose = createQuoteSource(client, async () => fallback, () => clock)
    const result = await choose(new AbortController().signal)
    assert.deepEqual(result, { ...fallback, source: 'Swissquote', fallback: true })
  }
})

test('过期会话和失效的工具参数在冷却后重新发现，故障当次不重复请求', async () => {
  for (const issue of [404, -32602]) {
    const tools = [quoteTool, flashTool]
    let time = clock
    const { client, sent } = fake({ tools, now: () => time, handle: (message, reply) => {
      if (message.params.arguments.code) {
        tools[0] = { name: 'get_quote', inputSchema: { type: 'object', properties: { symbol: { type: 'string' } } } }
        return issue === 404 ? new Response(null, { status: 404 }) :
          Response.json({ jsonrpc: '2.0', id: message.id, error: { code: issue, message: 'invalid params' } })
      }
      return Response.json(reply({ structuredContent: { status: 200, data: { ...quote, time: new Date(time).toISOString() } } }))
    } })
    await assert.rejects(client.quote())
    await assert.rejects(client.quote())
    assert.equal(sent.length, 4)
    time += 61000
    assert.equal((await client.quote()).price, 3100.25)
    assert.equal(sent.filter(r => r.method === 'initialize').length, 2)
    assert.deepEqual(sent.at(-1).params.arguments, { symbol: 'XAUUSD' })
  }
})

test('并发返回的短限流不覆盖更长的授权冷却时长', async () => {
  let time = clock
  const { client, sent } = fake({ now: () => time, handle: message =>
    new Response(null, { status: message.params.name === 'get_quote' ? 401 : 429 }) })
  await Promise.allSettled([client.quote(), client.flashes()])
  time += 61000
  await assert.rejects(client.quote())
  assert.equal(sent.length, 5)
})

test('不透传远端错误及凭证，授权拒绝与限流按状态码退避，禁止重试风暴', async () => {
  for (const status of [401, 403, 429]) {
    let time = clock
    const { client, sent } = fake({ now: () => time, handle: () =>
      new Response(dummy, { status, headers: { 'retry-after': '120' } }) })
    await assert.rejects(client.quote(), { message: '金十 MCP 暂不可用' })
    time += 61000
    await assert.rejects(client.flashes(), { message: '金十 MCP 暂不可用' })
    assert.equal(sent.length, 4)
  }
  const { client } = fake({ handle: () => { throw Error(dummy) } })
  await assert.rejects(client.quote(), { message: '金十 MCP 暂不可用' })
})

test('授权快讯优先并复用新闻筛选，过期、异常链接或授权失败回退公开来源且去重 ID 保持稳定', async () => {
  let publicReads = 0
  const read = async url => {
    if (url.includes('sina.com.cn')) return JSON.stringify({ result: { data: { feed: { list: [
      { id: 50, create_time: '2026-12-14 19:55:00', rich_text: '市场资讯' }
    ] } } } })
    if (url.includes('chinanews.com.cn')) {
      return '<item><title>体育</title><link>https://www.chinanews.com.cn/a.shtml</link><pubDate>Mon, 14 Dec 2026 19:30:00 +0800</pubDate></item>'
    }
    publicReads++
    return 'var newest = ' + JSON.stringify([{ id: flash.id, time: '2026-12-14 19:57:01', data: { content: flash.content } }])
  }
  const good = await fetchNews(read, clock, fake().client)
  assert.equal(publicReads, 0)
  assert.equal(good.items[0].source, '金十 MCP')
  assert.deepEqual(good.errors, [])
  for (const invalid of [{ url: 'https://example.org/' }, { time: '2026-12-13T19:05:00+08:00' },
    { title: '美联储 ' + dummy }, { title: '美联储 test-session' }]) {
    const { client } = fake({ handle: (_, reply) =>
      Response.json(reply({ structuredContent: { status: 200, data: { items: [{ ...flash, ...invalid }] } } })) })
    const fallback = await fetchNews(read, clock, client)
    assert.equal(fallback.items[0].source, '金十数据')
    assert.equal(fallback.items[0].id, good.items[0].id)
    assert.ok(fallback.errors[0].includes('MCP'))
    assert.equal(JSON.stringify(fallback).includes(dummy), false)
    assert.equal(JSON.stringify(fallback).includes('test-session'), false)
  }
  assert.equal(publicReads, 4)
})

test('授权与公开快讯均不可用时分别报告失败，不透传上游原文', async () => {
  const fail = async () => { throw Error(dummy) }
  const { errors } = await fetchNews(fail, clock, fake({ handle: fail }).client)
  assert.ok(errors.some(error => error.includes('金十 MCP')))
  assert.ok(errors.some(error => error.includes('金十数据')))
  assert.equal(errors.join('').includes(dummy), false)
})
