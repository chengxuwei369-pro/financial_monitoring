import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchXauHour, fetchXauMinutes, parseXauBars } from '../lib/xau-hour.mjs'

const start = Date.parse('2025-05-01T03:00:00Z') / 1000
const line = (offset, close = 3001) => [3000, close, 3005, 2997, start + offset]
const payload = lines => JSON.stringify({
  code: 20000, data: {
    fields: ['open_px','close_px','high_px','low_px','tick_at'],
    candle: {'XAUUSD.OTC': {market_type: 'forexdata', securities_type: 'commodity', lines}}
  }
})

test('XAUUSD.OTC uses field names and bar end time. A future bar cannot confirm a close', () => {
  const raw = payload([line(0),line(3600),line(7200)])
  const secondEnd = (start + 7200) * 1000
  assert.deepEqual(parseXauBars(raw, 3600, secondEnd - 1), [[secondEnd - 3600000,3000,3005,2997,3001]])
  assert.equal(parseXauBars(raw, 3600, secondEnd).at(-1)[0], secondEnd)
  assert.throws(() => parseXauBars(raw, 3600, start * 1000))
})

test('No futures substitutes, malformed fields, duplicate closes or gap filling', async () => {
  const raw = payload([line(0),line(0,3002),line(3600,4000),line(7200),line(3600 * 53)])
  assert.throws(() => parseXauBars(raw.replace('XAUUSD.OTC', 'GC.COMEX'), 3600))
  assert.throws(() => parseXauBars(raw.replace('forexdata', 'futures'), 3600))
  assert.throws(() => parseXauBars(raw.replace('close_px', 'settle_px'), 3600))
  const result = await fetchXauHour(async url => {
    assert.match(url, /prod_code=XAUUSD\.OTC.*period_type=3600/)
    return raw
  })
  assert.deepEqual(result.points, [[(start + 3600) * 1000,3002],[(start + 10800) * 1000,3001]])
  assert.deepEqual(result.errors, [])
  const unavailable = await fetchXauHour(async () => { throw Error('offline') })
  assert.equal(unavailable.points, undefined)
  assert.equal(unavailable.errors.length, 1)
})

test('The previous close comes from the spot snapshot and fails independently of minute bars', async () => {
  const ts = Math.floor(Date.now() / 1000)
  const read = async url => url.includes('/real?') ? JSON.stringify({
    code: 20000, data: {
      fields: ['prod_code','prod_name','update_time','preclose_px','last_px'],
      snapshot: {'XAUUSD.OTC': ['XAUUSD.OTC','现货黄金',ts,3021.3,3000]}
    }
  }) : payload([line(0),line(60),line(120)])
  const result = await fetchXauMinutes(read)
  assert.deepEqual(result.close, {value:3021.3, ts:ts * 1000})
  assert.deepEqual(result.points.at(-1), [(start + 120) * 1000,3000,3005,2997,3001])
  assert.deepEqual(result.errors, [])
  const wrong = await fetchXauMinutes(async url => (await read(url)).replace('现货黄金', '黄金期货'))
  assert.equal(wrong.close, undefined)
  assert.deepEqual(wrong.points, result.points)
  assert.equal(wrong.errors.length, 1)
})

test('日线排除当前交易日，月线跨年按自然月汇总，首尾残月不入图',async()=>{
  const {calendarBars}=await import('../lib/xau-hour.mjs')
  const candle=(date,o,h,l,c)=>[o,c,h,l,Date.parse(date)/1000]
  const rows=[
    candle('2024-12-31',2,3,1,2),candle('2025-01-02',3,5,2,4),
    candle('2025-01-31',4,6,3,5),candle('2025-02-03',5,7,4,6),
    candle('2025-02-04',6,100,1,7),candle('2025-03-03',7,8,6,8)
  ]
  const d=calendarBars(payload(rows),Date.parse('2025-02-04T10:00Z'))
  assert.deepEqual(d.points.at(-1),[Date.parse('2025-02-03'),5,7,4,6])
  assert.deepEqual(d.months,[[Date.parse('2025-01-02'),3,6,2,5]])
  assert.equal(d.active,Date.parse('2025-02-04'))
  assert.equal(calendarBars(payload(rows.slice(0,3))).months.length,0)
})
