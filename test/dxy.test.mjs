import test from 'node:test'
import assert from 'node:assert/strict'
import {fetchDxy, sinaHours, yahooHours} from '../lib/dxy.mjs'

const hour = 3600_000
const base = Date.parse('2026-01-01T00:00:00+08:00')
const at = n => base + n * hour

function chart(rows, fields = {}) {
  const meta = {
    symbol: 'DX-Y.NYB', instrumentType: 'INDEX', dataGranularity: '1h',
    regularMarketTime: at(4) / 1000, ...fields
  }
  return JSON.stringify({chart: {result: [{
    meta, timestamp: rows.map(([time]) => time / 1000),
    indicators: {quote: [{close: rows.map(([,price]) => price)}]}
  }]}})
}

test('Yahoo 拒绝美元指数期货、其他货币和错误周期', () => {
  for (const fields of [
    {symbol: 'DX=F'}, {instrumentType: 'FUTURE'}, {symbol: 'JPY=X'},
    {symbol: 'DXJ-Y.NYB'}, {dataGranularity: '1d'}, {regularMarketTime: null}
  ]) assert.throws(() => yahooHours(chart([[base, 102]], fields), at(5)))
})

test('Yahoo 开盘秒转收盘毫秒，受源时间和本地时钟双重约束', () => {
  const raw = chart([
    [at(0), 100], [at(1), 101], [at(2), null], [at(3), 102],
    [at(4), 103], [at(4.5), 104]
  ], {regularMarketTime: at(4.5) / 1000})
  assert.deepEqual(yahooHours(raw, at(6)), [[at(1), 100], [at(2), 101], [at(4), 102]])
  assert.deepEqual(yahooHours(raw, at(4) - 1), [[at(1), 100], [at(2), 101]])
})

test('Yahoo 跳过缩短的交易时段，缺少收盘的小时不补值', () => {
  const raw = chart([
    [at(0), 99], [at(0.5), 100], [at(1.5), 0], [at(2.5), null], [at(60), 103]
  ], {regularMarketTime: at(61) / 1000})
  assert.deepEqual(yahooHours(raw, at(61)), [[at(1.5), 100], [at(61), 103]])
})

const sina = rows => 'var _DINIW_60=(' + JSON.stringify(rows) + ');'

test('新浪标签本身是北京时间收盘，排除最后的未确认记录和非法日期', () => {
  const raw = sina([
    {d: '2026-01-01 01:00:00', c: '100.02'},
    {d: '2025-11-31 03:00:00', c: '100.03'},
    {d: '2026-01-01 00:00:00', c: '100.01'},
    {d: '2026-01-01 01:00:00', c: '100.04'},
    {d: '2026-01-01 01:15:00', c: '101.00'},
    {d: '2026-01-01 02:00:00', c: '99.93'}
  ])
  const confirmed = [[Date.parse('2025-12-31T16:00:00Z'), 100.01], [at(1), 100.04]]
  assert.deepEqual(sinaHours(raw, at(1.5)), confirmed)
  assert.deepEqual(sinaHours(raw, at(2.5)), confirmed)
  assert.throws(() => sinaHours(raw.replace('DINIW', 'USDJPY'), at(3)))
})

const latest = () => Math.floor(Date.now() / hour) * hour
const sinaData = (end, length=500) => sina(Array.from({length:length+1}, (_, i) => ({
  d: new Date(end - (length-1-i)*hour + 8*hour).toISOString().slice(0,19).replace('T',' '),
  c: '104.32'
})))
const yahooData = end => chart(Array.from({length:1000}, (_, i) =>
  [end - (1000 - i) * hour, 103]), {regularMarketTime:end/1000})

test('新浪已确认上一小时的收盘时只取一份历史，EMA200 有充分预热样本', async t => {
  const end = latest()
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(sinaData(end)))
  const result = await fetchDxy()
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(result.source, '新浪财经')
  assert.equal(result.points.length, 500)
  assert.deepEqual(result.points.at(-1), [end, 104.32])
  assert.deepEqual(result.errors, [])
})

test('新浪预热样本不足时用独立的 Yahoo 序列，双源失败时无替代行情', async t => {
  const end = latest()
  const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(
    url.includes('yahoo.com') ? yahooData(end) : sinaData(end,399)
  ))
  const result = await fetchDxy()
  assert.equal(result.source, 'Yahoo Finance')
  assert.equal(result.points.length, 1000)
  assert.deepEqual(result.points.at(-1), [end, 103])
  assert.deepEqual(result.errors, [])
  fetch.mock.mockImplementation(async () => new Response('', {status: 503}))
  const offline = await fetchDxy()
  assert.deepEqual(offline.points, [])
  assert.ok(offline.errors.length)
})

test('任一来源停更时采用最新完整序列，禁止跨来源填补小时线', async t => {
  const end = latest()
  const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(
    url.includes('yahoo.com') ? yahooData(end) : sinaData(end-hour)
  ))
  const result = await fetchDxy()
  assert.equal(fetch.mock.callCount(),2)
  assert.equal(result.source,'Yahoo Finance')
  assert.ok(result.points.every(([,v])=>v===103))
  fetch.mock.mockImplementation(async url=>new Response(
    url.includes('yahoo.com') ? yahooData(end-2*hour) : sinaData(end-hour)
  ))
  const history = await fetchDxy()
  assert.equal(history.source,'新浪财经')
  assert.ok(history.points.every(([,v])=>v===104.32))
})
