// All time stamps are close times. Seed EMAs with a simple average of the
// first complete window. The signal line starts at the first valid MACD.
function ema(period) {
  let count = 0, average = 0
  return value => {
    count++
    const weight = count <= period ? 1 / count : 2 / (period + 1)
    average += (value - average) * weight
    return count < period ? null : average
  }
}

function wilder14() {
  let prior = null, count = 0, gain = 0, loss = 0
  return close => {
    if (prior === null) {
      prior = close
      return null
    }
    const change = close - prior
    prior = close
    count++
    const divisor = Math.min(count, 14)
    gain += (Math.max(change, 0) - gain) / divisor
    loss += (Math.max(-change, 0) - loss) / divisor
    if (count < 14) return null
    return gain + loss === 0 ? 50 : 100 * (gain / (gain + loss))
  }
}

// Two closed bars on each side confirm the same strict pivot in both series.
// An unmatched price pivot breaks the pair. Never backdate to the turning bar.
function divergences() {
  const window = [], prior = {}
  return (price, rsi, emit) => {
    window.push({price, rsi})
    if (window.length < 5) return
    const center = window[2]
    const sides = window.filter((_, i) => i !== 2)
    window.shift()
    for (const sign of [1, -1]) {
      const isPivot = key => sides.every(p => sign * (center[key] - p[key]) > 0)
      if (!isPivot('price')) continue
      const old = prior[sign]
      prior[sign] = isPivot('rsi') ? center : null
      if (!old || !prior[sign] || sign * (center.price - old.price) <= 0 ||
          sign * (center.rsi - old.rsi) >= 0) continue
      const peak = sign > 0
      const [p1, p2] = formatPair(old.price, center.price)
      const [r1, r2] = formatPair(old.rsi, center.rsi)
      emit(peak ? 'bearish' : 'bullish',
        `金价${peak ? '高点' : '低点'}从 ${p1} ${peak ? '升至' : '降至'} ${p2}，RSI 同期从 ${r1} ${peak ? '降至' : '升至'} ${r2}。随后两根收盘确认。`)
    }
  }
}

function formatPair(a, b) {
  let places = 2
  while (places < 8 && a.toFixed(places) === b.toFixed(places)) places++
  return [a.toFixed(places), b.toFixed(places)]
}

function segment(events) {
  const fast = ema(12), slow = ema(26), signalLine = ema(9)
  const shortTrend = ema(20), longTrend = ema(50)
  const strength = wilder14(), checkPivots = divergences()
  let lastSide = null, priorRsi = null
  return (time, price) => {
    const emit = (type, reason) => events.push({type, time, price, reason})
    const a = fast(price), b = slow(price)
    const macd = b === null ? null : a - b
    const signal = macd === null ? null : signalLine(macd)
    if (signal !== null) {
      const delta = macd - signal
      const side = Math.abs(delta) < 1e-10 ? 0 : Math.sign(delta)
      if (side && lastSide !== null && lastSide !== side) {
        const [line, trigger] = formatPair(macd, signal)
        emit(side > 0 ? 'golden' : 'death', `MACD 快线 ${line} ${side > 0 ? '上穿' : '下穿'}信号线 ${trigger}。`)
      }
      // A touch followed by a bounce on the original side is not a crossover.
      if (side || lastSide === null) lastSide = side
    }
    const rsi = strength(price)
    if (rsi !== null) {
      if (priorRsi !== null) {
        if (priorRsi < 70 && rsi >= 70) emit('overbought', `RSI 升至 ${rsi.toFixed(2)}，进入超买区（≥70）。`)
        if (priorRsi > 30 && rsi <= 30) emit('oversold', `RSI 降至 ${rsi.toFixed(2)}，进入超卖区（≤30）。`)
      }
      priorRsi = rsi
      checkPivots(price, rsi, emit)
    }
    return {macd, signal, rsi, ema20: shortTrend(price), ema50: longTrend(price)}
  }
}

export function analyze(points, intervalMs, now = Date.now()) {
  const events = []
  let values = {macd: null, signal: null, rsi: null, ema20: null, ema50: null}
  if (!Array.isArray(points) || !Number.isSafeInteger(intervalMs) || intervalMs <= 0 || !Number.isFinite(now))
    return {...values, events, error: '收盘数据或周期无效'}
  let last = null, count = 0, step
  for (const point of points) {
    if (!Array.isArray(point)) continue
    const [time, price] = point
    if (!Number.isSafeInteger(time) || time < 0 || time > now || (last !== null && time <= last) ||
        !Number.isFinite(price) || price <= 0) continue
    if (last === null || time - last !== intervalMs) {
      step = segment(events)
      count = 0
    }
    values = step(time, price)
    last = time
    count++
  }
  const error = count === 0 ? '暂无有效收盘数据' :
    count < 35 ? `连续收盘数据仅 ${count} 根，确认 MACD 交叉至少需 35 根` : null
  return {...values, events, error}
}
