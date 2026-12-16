import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../public/technical.mjs'

const interval = 300_000
const points = prices => prices.map((p, i) => [i * interval, p])
const run = prices => analyze(points(prices), interval)
const ramp = n => Array.from({length: n}, (_, i) => i + 1)
const alternating = Array.from({length: 36}, (_, i) => 100 + i % 2)
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} vs ${expected}`)

test('EMA20 and EMA50 use exact windows and then exponential weights', () => {
  assert.equal(run(ramp(19)).ema20, null)
  near(run(ramp(20)).ema20, 10.5)
  assert.equal(run(ramp(49)).ema50, null)
  near(run(ramp(50)).ema50, 25.5)
  const result = run([...ramp(50), 61])
  near(result.ema20, 40.5 + (61 - 40.5) * 2 / 21)
  near(result.ema50, 25.5 + (61 - 25.5) * 2 / 51)
  assert.equal(result.error, null)
})

test('MACD crosses only after a complete signal window, at the confirming close', () => {
  assert.equal(run(ramp(25)).macd, null)
  near(run(ramp(26)).macd, 7)
  assert.equal(run(ramp(33)).signal, null)
  near(run(ramp(34)).signal, 7)
  assert.deepEqual(run(ramp(34)).events, [])
  const upward = run([...ramp(34), 36])
  near(upward.macd, 7 + 2 / 13 - 2 / 27)
  near(upward.signal, 7 + (2 / 13 - 2 / 27) * 2 / 10)
  const {events} = run([...ramp(34), 36, 20])
  assert.deepEqual(events.map(e => [e.type, e.time, e.price]), [
    ['golden', 34 * interval, 36], ['death', 35 * interval, 20]
  ])
  assert.match(events[0].reason, /7\.08.*上穿.*7\.02/)
  assert.match(events[1].reason, /下穿/)
})

test('RSI starts after 14 changes and uses Wilder smoothing and neutral flat prices', () => {
  const series = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28]
  assert.equal(run(series.slice(0, -1)).rsi, null)
  near(run(series).rsi, 70.46413502109705)
  near(run([...series, 46]).rsi, 66.24961855355504)
  assert.equal(run(ramp(50)).rsi, 100)
  assert.equal(run(ramp(50).reverse()).rsi, 0)
  const flat = run(Array(60).fill(3333.33))
  assert.equal(flat.rsi, 50)
  assert.deepEqual(flat.events, [])
})

test('One entry per RSI excursion, independent of the latest RSI state', () => {
  const {rsi, events} = run([...alternating, 121, 122, 123, 89, 70, 70, 70, 90])
  assert.ok(rsi > 30 && rsi < 70)
  const entries = events.filter(e => e.type.startsWith('over'))
  assert.deepEqual(entries.map(e => [e.type, e.price]), [['overbought', 121], ['oversold', 70]])
  assert.match(entries[0].reason, /81\.19.*70/)
  assert.match(entries[1].reason, /28\.11.*30/)
})

test('Divergence requires two strict joint pivots and two later closed bars', () => {
  const lows = [...alternating, 96, 91, 80, 91, 96, 99, 90, 85, 79, 83, 91]
  for (const [prices, type] of [[lows, 'bullish'], [lows.map(x => 200 - x), 'bearish']]) {
    const bars = points(prices)
    const [time, price] = bars.at(-1)
    assert.equal(analyze(bars, interval, time - 1).events.some(e => e.type === type), false)
    const matches = analyze(bars, interval, time).events.filter(e => e.type === type)
    assert.equal(matches.length, 1)
    assert.equal(matches[0].time, time)
    assert.equal(matches[0].price, price)
    assert.match(matches[0].reason, /金价.+\d+.*RSI.+\d+/)
  }
  const tied = [...lows.slice(0, -2), 79, 91]
  assert.equal(run(tied).events.some(e => e.type === 'bullish'), false)
})

test('Skipped intervals reset windows. Duplicates and future bars do not create events', () => {
  const bars = points([...ramp(50), 1000])
  const asOf = bars.at(-2)[0]
  assert.deepEqual(analyze([...bars, [asOf, 1]], interval, asOf), run(ramp(50)))
  bars[49][1] = NaN
  const result = analyze(bars, interval)
  assert.equal(result.ema50, null)
  assert.equal(result.macd, null)
  assert.equal(result.rsi, null)
  assert.deepEqual(result.events, [])
  assert.match(result.error, /仅 1 根/)
  assert.ok(analyze([], interval).error)
  assert.ok(analyze(bars, 0).error)
})
