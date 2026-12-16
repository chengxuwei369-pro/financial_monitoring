import assert from 'node:assert/strict'
import test from 'node:test'
import { parseSwiss, parseMinutes, referenceClose } from '../lib/gold.mjs'
import { ageStatus } from '../public/monitor.mjs'

const minute = 60_000
const start = Date.parse('2026-01-01T00:00:00+08:00')
const standard = {spreadProfile: 'standard', bid: 2580.1, ask: 2580.5}
const premium = {spreadProfile: 'premium', bid: 2580.2, ask: 2580.4}
const venue = {
  topo: {platform: 'AT', server: 'AT'},
  ts: start,
  spreadProfilePrices: [premium, standard]
}

test('Swissquote 只取同一 AT 标准档的买卖价，保留报价和接收两个时间', () => {
  const other = {...venue, topo: {platform: 'AT', server: 'Live5'}, ts: start - 20_000}
  for (const venues of [[other, venue], [venue, other]]) {
    assert.deepEqual(parseSwiss(venues, start + 800), {
      ts: start, received: start + 800, bid: 2580.1, ask: 2580.5
    })
  }
  assert.throws(() => parseSwiss([other], start))
  assert.throws(() => parseSwiss([{...venue, spreadProfilePrices: [premium]}], start))
  for (const bad of [{bid: 0}, {ask: 2580}, {bid: NaN}, {ask: Infinity}, {bid: '2580'}]) {
    assert.throws(() => parseSwiss([{...venue, spreadProfilePrices: [{...standard, ...bad}]}], start))
  }
  assert.throws(() => parseSwiss([{...venue, ts: start / 1000}], start))
})

test('五秒即过期，延迟到达不重置时效，源时间超前超过一秒视为时钟异常', () => {
  const q = {ts: start, received: start + 200}
  assert.equal(ageStatus(null, start), 'waiting')
  assert.equal(ageStatus(q, start + 4999), 'fresh')
  assert.equal(ageStatus(q, start + 5000), 'stale')
  assert.equal(ageStatus({...q, received: start + 6000}, start + 6000), 'stale')
  assert.equal(ageStatus(q, start - 1001), 'clock')
  assert.equal(ageStatus({...q, received: start - 1001}, start + 100), 'clock')
  assert.equal(ageStatus({...q, ts: NaN}, start), 'clock')
  assert.equal(ageStatus({ts: start}, start), 'clock')
})

const reference = 'var hq_str_fx_sxauusd="00:00:01,2580.1,2580.5,2590.123,10,2570,2592,2550,2580.3,黄金盎司兑美元,0,0,0,,0,0,,2026-01-01";'

test('参考昨收取 XAU/USD 昨收字段，跨日按北京时间解析', () => {
  assert.deepEqual(referenceClose(reference, start + minute), {
    value: 2590.123, ts: Date.parse('2025-12-31T16:00:01Z')
  })
  for (const invalid of [
    reference.replace('fx_sxauusd', 'hf_GC'),
    reference.replace('黄金盎司兑美元', '美元兑日元'),
    reference.replace('2590.123', '0'),
    reference.replace('2590.123', 'Infinity'),
    reference.replace('00:00:01', '00:01:01'),
    reference.replace('2026-01-01', '2025-12-27')
  ]) assert.throws(() => referenceClose(invalid, start))
})

function bar(m, patch) {
  return {
    d: '2026-01-01 00:0' + m + ':00',
    o: '2580', h: '2583', l: '2577', c: '2581', ...patch
  }
}
const jsonp = rows => 'var x=(' + JSON.stringify(rows) + ');'

test('分钟线按收盘时间排序与去重，排除未来、未确认及异常 K 线，保留真实缺口', () => {
  const raw = jsonp([
    bar(3), bar(0), bar(0, {c: '2581.1234567'}),
    bar(1, {h: '2579'}), bar(2, {l: '0'}), bar(4, {c: 'NaN'}),
    bar(5), bar(6, {d: '2026-01-01 00:06:20'}), bar(8)
  ])
  assert.deepEqual(parseMinutes(raw, start + 7 * minute), [
    [start + minute, 2580, 2583, 2577, 2581.123457],
    [start + 4 * minute, 2580, 2583, 2577, 2581]
  ])
  // Even a stale final observation may be partial. Require another valid row.
  assert.throws(() => parseMinutes(jsonp([bar(0)]), start + 5 * minute))
  assert.throws(() => parseMinutes(jsonp([bar(0), bar(1)]), start + minute - 1))
  assert.throws(() => parseMinutes('var x=(not_json);', start))
})

test('不允许无效的日历日期自动滚入下月', () => {
  const now = Date.parse('2026-03-02T00:05:00+08:00')
  const impossible = str => str.replaceAll('2026-01-01', '2026-02-30')
  assert.throws(() => parseMinutes(impossible(jsonp([bar(0), bar(1)])), now))
  assert.throws(() => referenceClose(impossible(reference), now))
})
