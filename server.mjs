import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {networkInterfaces} from 'node:os'
import {setTimeout as sleep} from 'node:timers/promises'
import {fetchNews} from './lib/news.mjs'
import {dailyLiquidityDue,fetchLiquidity} from './lib/liquidity.mjs'
import {fetchBonds} from './lib/yields.mjs'
import {fetchCross} from './lib/cross.mjs'
import {createJin10} from './lib/jin10.mjs'
import {createQuoteSource} from './lib/quote-source.mjs'
import {fetchHistory, quoteInterval} from './lib/gold.mjs'
import {fetchFed} from './lib/fed.mjs'
import {fetchTreasury} from './lib/treasury.mjs'
import {ageStatus} from './public/monitor.js'

const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 8787)
const localAddress = address => /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address)
function lanAddresses() {
  return Object.values(networkInterfaces()).flat()
    .filter(i => i.family === 'IPv4' && !i.internal && localAddress(i.address)).map(i => i.address)
}
function allowedHost(req) {
  // The socket's local address follows Wi-Fi changes without restarting the server.
  const name = req.headers.host?.split(':')[0]
  const address = req.socket.localAddress
  return localAddress(address) && (name === address || (name === 'localhost' && address === '127.0.0.1'))
}
const jin10 = createJin10()
const quoteSource = createQuoteSource(jin10)
const stream = !jin10.enabled && Boolean(process.env.TWELVE_DATA_API_KEY?.trim())
const source = stream ? 'Twelve Data' : jin10.enabled ? '金十 MCP' : 'Swissquote'
const clients = new Set()
const feeds = new Map()
const marketInterval = 30000
const schedules = [
  ['history', fetchHistory, 30000],
  ['cross', fetchCross, marketInterval],
  ['bonds', fetchBonds, marketInterval],
  ['news', () => fetchNews(undefined,Date.now(),jin10), 60000],
  ['dxy', async ()=>(await import('./lib/dxy.mjs')).fetchDxy(), 180000],
  ['xauDay', async ()=>(await import('./lib/xau-hour.mjs')).fetchXauDay(), 600000],
  ['xauHour', async ()=>(await import('./lib/xau-hour.mjs')).fetchXauHour(), 180000],
  ['fed', fetchFed, 180000],
  ['treasury', fetchTreasury, 180000],
  ['liquidity', fetchLiquidity, 900000]
]
let controller, lastQuote, idleTimer

function send(client, type, data) {
  // Close slow connections instead of queueing old prices.
  if (!client.write('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n')) {
    if (client.writableLength > 512 * 1024) client.destroy()
  }
}
function push(type, data) {
  for (const client of clients) send(client, type, data)
}
async function refresh(name, load, interval) {
  const cache = feeds.get(name)
  const market=name==='cross'||name==='bonds'
  const now=Date.now()
  const failed=Boolean(cache?.errors?.length)
  const daily=name==='liquidity' && dailyLiquidityDue(cache?.started,now,failed)
  if (cache?.loading || (!clients.size && !daily)) return
  const retry = !failed || market ? interval :
    name==='liquidity' ? 120000 : name==='history' ? 9000 : 30000
  if (!daily && now - (market ? cache?.started : cache?.checked) < retry) return
  feeds.set(name, {...cache, loading:true})
  const started=Date.now()
  let result
  try { result = await load() }
  catch { result = {errors:['数据源访问失败']} }
  const value = {...result, started, checked: Date.now()}
  if (cache?.points && !value.points?.length) {
    for (const key of ['points','source','url','note','bars','months','active']) value[key] = cache[key]
    if (name === 'history') value.close=cache.close
    value.cached = true
  }
  if (value.errors?.length && cache?.checked) {
    // Keep the last dated data visible through a temporary upstream outage.
    // Cache is never used for the live gold price.
    const missing = cache.metrics?.filter(m => !value.metrics?.some(n=>n.id===m.id)) || []
    if (missing.length) {
      value.metrics = [...(value.metrics||[]), ...missing.map(m=>({...m,cached:true}))]
      value.errors.push('缺失项目保留上次数据')
    }
    if (!value.items?.length && cache.items?.length) {
      value.items = cache.items
      value.errors.push('以下为上次读取的记录')
    }
  }
  feeds.set(name, value)
  push(name, value)
}

function onQuote(q) {
  const price = q.price ?? (q.bid + q.ask) / 2
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(q.ts)) return
  if (lastQuote && (q.ts < lastQuote.ts || (q.ts === lastQuote.ts && (!stream || price === lastQuote.price)))) {
    if (ageStatus(lastQuote, Date.now()) === 'stale') push('stale', lastQuote)
    return
  }
  if (ageStatus(q, Date.now()) === 'clock') return push('fault', '报价时钟异常')
  lastQuote = {...q, price, source:q.source||source}
  push('quote', lastQuote)
}

async function run(signal) {
  let backoff = 1000
  const fault = () => push('fault', '行情源断流，正在重连')
  while (!signal.aborted) {
    const start = Date.now()
    let delay
    try {
      if (stream) {
        const {streamTwelve} = await import('./lib/twelve.mjs')
        await streamTwelve({signal, onQuote(q) { if (!signal.aborted) { backoff = 1000; onQuote(q) } }})
        if (!signal.aborted) throw Error()
      } else {
        const q = await quoteSource(signal)
        if (signal.aborted) return
        onQuote(q)
        backoff = 1000
        delay = Math.max(200, quoteInterval - (Date.now() - start))
      }
    } catch {
      if (signal.aborted) return
      fault()
      delay = backoff = Math.min(backoff * 2, stream ? 30000 : 6000)
    }
    await sleep(delay, null, {signal}).catch(() => {})
  }
}

function connect(res) {
  clearTimeout(idleTimer)
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no',
    'Connection': 'keep-alive'
  })
  res.write('retry: 1500\n\n')
  clients.add(res)
  send(res, 'init', {source, stream, last: lastQuote, time:Date.now()})
  for (const [name,,interval] of schedules) {
    const data = feeds.get(name)
    if (name==='liquidity' && dailyLiquidityDue(data?.started)) continue
    if (data?.checked && Date.now() - data.checked < interval) send(res, name, data)
  }
  if (!controller) {
    controller = new AbortController()
    run(controller.signal)
  }
  for (const args of schedules) refresh(...args)
  res.on('close', () => {
    clients.delete(res)
    if (!clients.size) idleTimer = setTimeout(() => {
      controller?.abort()
      controller = null
    }, 3000)
  })
}

const dailyFeed=schedules.find(([name])=>name==='liquidity')
setInterval(() => {
  if (!clients.size) {
    refresh(...dailyFeed)
    return
  }
  push('pulse', Date.now())
  for (const args of schedules) refresh(...args)
}, 2000).unref()

const mime = {html:'text/html',css:'text/css',js:'text/javascript',svg:'image/svg+xml',webp:'image/webp'}
const server = http.createServer(async (req,res) => {
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
  if (!localAddress(req.socket.remoteAddress) || req.method !== 'GET' || !allowedHost(req) ||
      req.headers['sec-fetch-site'] === 'cross-site' && req.headers['sec-fetch-mode'] !== 'navigate') {
    res.writeHead(403).end()
    return
  }
  const path = req.url.split('?')[0]
  if (path === '/api/events') return connect(res)
  if (path === '/api/time') return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(Date.now()))
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (/^[a-z-]+\.(html|css|js|svg|webp)$/.test(file)) {
    try {
      const body = await readFile(new URL('public/' + file, import.meta.url))
      res.writeHead(200, {'Content-Type': mime[file.split('.')[1]] + (file.endsWith('.webp')?'':'; charset=utf-8')}).end(body)
      return
    } catch {}
  }
  res.writeHead(404).end()
})
server.listen(port, host, () => {
  for (const address of host === '0.0.0.0' ? ['127.0.0.1', ...lanAddresses()] : [host])
    console.log('成功带你看世界 · ' + source + '   http://' + address + ':' + server.address().port + '/')
})
