export const STALE = 5000

export function ageStatus(quote, now) {
  if (!quote) return 'waiting'
  if (![quote.ts,quote.received,now].every(Number.isFinite)) return 'clock'
  const age = now - quote.ts
  if (age < -1000 || quote.received - quote.ts < -1000) return 'clock'
  return age >= STALE ? 'stale' : 'fresh'
}

// A recent 15-minute close can outlive a stalled minute feed. Check both
// clocks independently before comparing the live quote to its zones.
export function historyIsCurrent(latestMinute, close, minutes, now) {
  if (![latestMinute,close,minutes,now].every(Number.isFinite) || minutes <= 0) return false
  return close <= latestMinute && latestMinute <= now &&
    now - latestMinute < 180000 && now - close < minutes * 60000 + 120000
}

export function zoneTitle(zone, side = zone.side) {
  const name = side === 'support' ? '支撑' : '阻力'
  return zone?.broken && !zone.recovered ? '原' + name : name
}

// Input and output use [closeTime, open, high, low, close]. Only aggregate
// complete contiguous minute groups and keep the latest unbroken session.
export function barsFor(rows, minutes, now) {
  const width = minutes * 60000
  const bars = []
  let pending = [], prior
  for (const row of rows) {
    const [t] = row
    if (t > now) break
    if (prior != null && t-prior !== 60000) {
      bars.length = 0
      pending = []
    }
    prior = t
    if ((t - 60000) % width === 0) pending = []
    pending.push(row)
    if (t % width !== 0) continue
    if (pending.length === minutes && pending.every(([s],i)=>s === t-width+(i+1)*60000)) {
      if (bars.length && t-bars.at(-1)[0] !== width) bars.length = 0
      bars.push([t,pending[0][1],Math.max(...pending.map(r=>r[2])),Math.min(...pending.map(r=>r[3])),row[4]])
    }
    pending = []
  }
  return bars
}

function atrSeries(bars) {
  let avg = 0
  return bars.map((bar,i)=>{
    const [,o,h,l] = bar
    const prev = bars[i-1]?.[4] ?? o
    avg += (Math.max(h-l,Math.abs(h-prev),Math.abs(l-prev))-avg) / Math.min(i+1,14)
    return i < 13 ? null : avg
  })
}

// Replay confirmations in chronological order. A live price never participates
// in choosing a zone. Hold a broken level through at least 12 further bars.
export function zones(bars) {
  const atr = atrSeries(bars)
  const out = {atr:atr.at(-1) ?? null}
  for (const side of ['support','resistance']) {
    const low = side === 'support'
    const field = low ? 3 : 2
    const sign = low ? -1 : 1
    let current = null, previous = null
    for (let i=13; i<bars.length; i++) {
      const [time,,,,close] = bars[i]
      if (current) {
        const d = (close-current.center)*sign
        if (d > current.width && !current.broken) {
          current.broken = time
          current.recovered = null
          current.lock = i+12
        } else if (d < -current.width && current.broken && !current.recovered) {
          current.recovered = time
          current.lock = Math.max(current.lock, i+3)
        } else if (d > current.width && current.recovered) {
          current.broken = time
          current.recovered = null
          current.lock = i+12
        }
        if (current.broken) {
          const {lo,hi,broken,recovered} = current
          previous = {lo,hi,broken,recovered}
        }
        if (i - current.index > 80 && i > current.lock) current = null
      }
      const center = bars[i-2][field]
      const pivot = [-2,-1,1,2].every(k=>{
        const delta = sign*(center-bars[i-2+k][field])
        return k<0 ? delta >= 0 : delta > 0
      })
      if (!pivot || !(atr[i] > 0) || (current && i<=current.lock)) continue
      const width = atr[i]/4
      current = {side,center,width,previous,lo:center-width,hi:center+width,confirmed:time,
        pivot:bars[i-2][0],index:i,lock:-1,broken:null,recovered:null}
    }
    out[side] = current
  }
  return out
}

export function levelState(zone, live, atr) {
  const low = zone.side === 'support'
  const outside = live != null && (low ? live < zone.lo : live > zone.hi)
  const back = live != null && (low ? live > zone.hi : live < zone.lo)
  const distance = live == null ? null : Math.max(0,zone.lo-live,live-zone.hi)
  let state
  if (zone.broken && !zone.recovered) {
    state = (low ? '收盘已跌破' : '收盘已突破') + (back ? (low ? ' · 盘中回升' : ' · 盘中回落') : '')
  } else if (outside) state = low ? '盘中下穿' : '盘中上穿'
  else if (zone.recovered) state = low ? '收盘已站回' : '收盘已回落'
  else if (live == null) state = '仅看收盘'
  else if (distance === 0) state = '区间内'
  else if (distance <= atr/2) state = '接近' + (low ? '支撑' : '阻力')
  else state = low ? '支撑上方' : '阻力下方'
  return {state,distance}
}
