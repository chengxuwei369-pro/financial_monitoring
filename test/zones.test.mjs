import assert from 'node:assert/strict'
import test from 'node:test'
import { barsFor, zones, levelState } from '../public/monitor.mjs'

const minute = 60_000
const step = 5 * minute
const minutes = Array.from({length: 15}, (_, i) =>
  [(i + 1) * minute, 100 + i, 103 + i, 99 + i, 101 + i])

test('五分钟线按时钟对齐，排除未收盘和开头残缺的组', () => {
  const first = [step, 100, 107, 99, 105]
  const second = [2 * step, 105, 112, 104, 110]
  assert.deepEqual(barsFor(minutes, 5, step - 1), [])
  assert.deepEqual(barsFor(minutes, 5, step), [first])
  assert.deepEqual(barsFor(minutes, 5, 3 * step - 1), [first, second])
  assert.deepEqual(barsFor(minutes.slice(1), 5, 2 * step), [second])
  assert.deepEqual(barsFor(minutes, 15, 3 * step), [[3 * step, 100, 117, 99, 115]])
})

test('第八分钟缺失时不跨缺口拼接，也不拿旧区间冒充当前时段', () => {
  const gap = minutes.filter(([t]) => t !== 8 * minute)
  assert.deepEqual(barsFor(gap, 5, 12 * minute), [])
  assert.deepEqual(barsFor(gap, 5, 15 * minute), [[3 * step, 110, 117, 109, 115]])
})

// Four-point ranges except for one wide candle, followed by two closed
// candles that confirm both extremes. No live observations enter this set.
const seed = Array.from({length: 16}, (_, i) =>
  [(i + 1) * step, 100, i === 13 ? 106 : 102, i === 13 ? 94 : 98, 100])
const next = (bars, open, high, low, close) =>
  [...bars, [(bars.length + 1) * step, open, high, low, close]]

test('ATR 预热后需两根后续收盘确认枢轴，区间半宽为确认时 ATR 的四分之一', () => {
  assert.deepEqual(zones(seed.slice(0, 13)), {support: null, resistance: null, atr: null})
  const pending = zones(seed.slice(0, -1))
  assert.equal(pending.support, null)
  assert.equal(pending.resistance, null)
  const {support, resistance, atr} = zones(seed)
  const expected = 4 + (8 / 14) * (13 / 14) ** 2
  assert.ok(Math.abs(atr - expected) < 1e-10)
  assert.equal(support.center, 94)
  assert.equal(resistance.center, 106)
  for (const zone of [support, resistance]) {
    assert.equal(zone.pivot, 14 * step)
    assert.equal(zone.confirmed, 16 * step)
    assert.equal(zone.width, atr / 4)
    assert.equal(zone.lo, zone.center - zone.width)
    assert.equal(zone.hi, zone.center + zone.width)
  }
})

test('只看收盘、接近、区间内和盘中穿越分别显示，影线越界不算收盘跌破', () => {
  const {support, resistance, atr} = zones(seed)
  assert.deepEqual(levelState(support, null, atr), {state: '仅看收盘', distance: null})
  assert.deepEqual(levelState(support, support.lo, atr), {state: '区间内', distance: 0})
  assert.equal(levelState(support, support.hi + 1, atr).state, '接近支撑')
  assert.equal(levelState(resistance, resistance.lo - 1, atr).state, '接近阻力')
  assert.equal(levelState(support, 90, atr).state, '盘中下穿')
  assert.equal(levelState(resistance, 110, atr).state, '盘中上穿')
  const wick = zones(next(seed, 100, 110, 90, 100))
  assert.equal(wick.support.broken, null)
  assert.equal(wick.resistance.broken, null)
})

test('收盘跌破后连续十二根内，即使多次确认更低枢轴也不下调支撑', () => {
  const original = zones(seed).support
  let bars = next(seed, 100, 100, 87, 90)
  for (let n = 1; n <= 12; n++) {
    // A lower pivot at n=10 would otherwise be confirmed at n=12.
    bars = next(bars, 90, 91, n % 4 === 2 ? 84 - n : 88, 90)
    const {support, atr} = zones(bars)
    assert.equal(support.broken, 17 * step)
    assert.equal(support.recovered, null)
    assert.equal(support.center, original.center)
    assert.equal(support.width, original.width)
    assert.equal(support.confirmed, original.confirmed)
    assert.equal(levelState(support, 90, atr).state, '收盘已跌破')
  }
})

test('支撑需要收盘越过上沿才站回，再次跌破重新记时', () => {
  const broken = next(seed, 100, 100, 87, 90)
  const inside = next(broken, 90, 97, 89, 94)
  const {support, atr} = zones(inside)
  assert.equal(support.recovered, null)
  assert.equal(levelState(support, 97, atr).state, '收盘已跌破 · 盘中回升')
  const recovered = next(inside, 94, 99, 93, 97)
  const after = zones(recovered)
  assert.equal(after.support.recovered, 19 * step)
  assert.equal(levelState(after.support, 99, after.atr).state, '收盘已站回')
  const again = zones(next(recovered, 97, 98, 88, 90))
  assert.equal(again.support.broken, 20 * step)
  assert.equal(again.support.recovered, null)
})

test('阻力收盘突破后区分盘中回落和收盘回落，突破位不跟随上移', () => {
  const broken = next(seed, 100, 114, 99, 110)
  const {resistance, atr} = zones(broken)
  assert.equal(resistance.broken, 17 * step)
  assert.equal(levelState(resistance, 111, atr).state, '收盘已突破')
  assert.equal(levelState(resistance, 100, atr).state, '收盘已突破 · 盘中回落')
  const inside = next(broken, 110, 112, 100, 106)
  assert.equal(zones(inside).resistance.recovered, null)
  const after = zones(next(inside, 106, 107, 98, 100))
  assert.equal(after.resistance.center, 106)
  assert.equal(after.resistance.recovered, 19 * step)
  assert.equal(levelState(after.resistance, 100, after.atr).state, '收盘已回落')
})
