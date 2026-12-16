import test from 'node:test'
import assert from 'node:assert/strict'
import { streamTwelve } from '../lib/twelve.mjs'

const price = {
  event: 'price', symbol: 'XAU/USD', type: 'Physical Currency',
  currency_base: 'Gold Spot', currency: 'USD',
  timestamp: 1647950462, price: 1925.18, bid: 1925.05, ask: 1925.32
}

// No network or account access. Both the WebSocket and environment are local
// to the test, including the run in which no key is configured.
function connect(t, key = 'test-only') {
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']})
  t.mock.property(process, 'env', {TWELVE_DATA_API_KEY: key})
  const quotes = []
  const sent = []
  const controller = new AbortController()
  const unavailable = t.mock.fn()
  let socket
  t.mock.property(globalThis, 'WebSocket', class {
    constructor(url, options) {
      this.url = url
      this.options = options
      socket = this
    }
    send(data) { sent.push(JSON.parse(data)) }
    receive(event) { this.onmessage({data: JSON.stringify(event)}) }
    close() { this.closed = true }
  })
  const result = streamTwelve({
    signal: controller.signal,
    onQuote: quote => quotes.push(quote),
    onUnavailable: unavailable
  })
  return {socket, sent, controller, quotes, result, unavailable}
}

test('仅订阅伦敦现货金，保留同秒多笔、源时间和可选双边报价', async t => {
  const {socket, sent, controller, quotes, result, unavailable} = connect(t)
  assert.equal(socket.url, 'wss://ws.twelvedata.com/v1/quotes/price')
  assert.equal(socket.options.headers['X-TD-APIKEY'], 'test-only')
  socket.onopen()
  assert.deepEqual(sent, [{action: 'subscribe', params: {symbols: 'XAU/USD'}}])
  socket.receive({event: 'subscribe-status', status: 'ok', success: [{symbol: 'XAU/USD'}]})
  const start = Date.now()
  socket.receive(price)
  socket.receive({...price, price: 1925.19, bid: null, ask: null})
  for (const invalid of [
    {symbol: 'GC=F'}, {symbol: 'GLD'}, {type: 'Future'}, {currency_base: 'Gold Futures'},
    {timestamp: null}, {timestamp: Date.now()}, {price: -1}, {price: 'invalid'}
  ]) socket.receive({...price, ...invalid})
  assert.equal(quotes.length, 2)
  assert.ok(quotes.every(q => q.received >= start && q.received <= Date.now()))
  assert.deepEqual(quotes.map(({received, ...fields}) => fields), [
    {ts: 1647950462000, price: 1925.18, bid: 1925.05, ask: 1925.32},
    {ts: 1647950462000, price: 1925.19}
  ])
  controller.abort()
  await result
  socket.receive(price)
  t.mock.timers.tick(60_000)
  assert.equal(quotes.length, 2)
  assert.equal(sent.length, 1)
  assert.equal(socket.closed, true)
  assert.equal(unavailable.mock.callCount(), 0)
})

test('每 10 秒发心跳，心跳不会刷新报价，消息超时只报告一次', async t => {
  const {socket, sent, quotes, result, unavailable} = connect(t)
  socket.onopen()
  socket.receive(price)
  t.mock.timers.tick(10_000)
  assert.deepEqual(sent.at(-1), {action: 'heartbeat'})
  socket.receive({event: 'heartbeat', status: 'ok'})
  t.mock.timers.tick(34_999)
  assert.equal(unavailable.mock.callCount(), 0)
  t.mock.timers.tick(1)
  await assert.rejects(result, /超时/)
  assert.equal(socket.closed, true)
  socket.onerror()
  socket.onclose()
  assert.equal(unavailable.mock.callCount(), 1)
  assert.equal(quotes.length, 1)
})

test('未完成订阅时仅心跳不会掩盖超时', async t => {
  const {socket, result} = connect(t)
  socket.onopen()
  t.mock.timers.tick(10_000)
  socket.receive({event: 'heartbeat', status: 'ok'})
  t.mock.timers.tick(5_000)
  await assert.rejects(result, /超时/)
})

test('订阅拒绝、断线或错误响应只返回固定消息，不输出密钥', async t => {
  for (const [failure, trigger] of [
    ['拒绝', s => s.receive({event: 'subscribe-status', status: 'failed', message: 'test-only'})],
    ['其他品种', s => s.receive({event: 'subscribe-status', success: [{symbol: 'GLD'}]})],
    ['断线', s => s.onclose({reason: 'test-only'})],
    ['协议异常', s => s.onmessage({data: 'test-only'})]
  ]) await t.test(failure, async sub => {
    const {socket, result, unavailable} = connect(sub)
    socket.onopen()
    trigger(socket)
    await assert.rejects(result, error => {
      assert.match(error.message, /Twelve Data/)
      assert.doesNotMatch(error.stack, /test-only/)
      return true
    })
    assert.equal(unavailable.mock.callCount(), 1)
  })
})

test('未配置密钥时不会发起连接', async t => {
  const {socket, result} = connect(t, '')
  await assert.rejects(result, /未配置/)
  assert.equal(socket, undefined)
})
