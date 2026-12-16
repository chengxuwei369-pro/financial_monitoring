import {getText} from './net.mjs'

const yahoo = 'https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?range=3mo&interval=60m'
const sina = 'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20_DINIW_60=/NewForexService.getOldMinKline?symbol=DINIW&scale=60&datalen=1000'
const hour = 3_600_000

// Yahoo labels each candle at the start. Never use the trailing live tick,
// even after the hour rolls over locally while the source is still delayed.
export function yahooHours(raw, now) {
  const {meta, timestamp, indicators} = JSON.parse(raw).chart.result[0]
  if (meta.symbol !== 'DX-Y.NYB' || meta.instrumentType !== 'INDEX' ||
      !['1h','60m'].includes(meta.dataGranularity) || !Number.isSafeInteger(meta.regularMarketTime)) {
    throw Error('美元指数小时数据标识无效')
  }
  const closes = indicators.quote[0].close
  const cutoff = Math.min(now, meta.regularMarketTime * 1000)
  const points = new Map()
  for (const [i, start] of timestamp.entries()) {
    const end = start * 1000 + hour
    const price = closes[i]
    if (!Number.isSafeInteger(start) || start <= 0 || end > cutoff ||
        !Number.isFinite(price) || price <= 0) continue
    // Some holiday sessions have a shortened last interval.
    const next = timestamp[i+1]
    if (next > start && next * 1000 < end) continue
    points.set(end, +price.toFixed(6))
  }
  return [...points].sort((a,b) => a[0]-b[0])
}

// DINIW's old FX service labels hours by Beijing close, and publishes a
// provisional next hour. Require a later observation to confirm each close.
export function sinaHours(raw, now) {
  const rows = JSON.parse(raw.match(/var\s+_DINIW_60\s*=\s*\((\[[\s\S]*\])\);/)?.[1])
  const points = new Map()
  for (const {d,c} of rows) {
    if (!/^\d{4}-\d\d-\d\d \d\d:00:00$/.test(d)) continue
    const local = d.replace(' ', 'T')
    const end = Date.parse(local + '+08:00')
    const price = Number(c)
    if (!Number.isFinite(end) || end > now + hour ||
        new Date(end + 8 * hour).toISOString().slice(0,19) !== local ||
        !Number.isFinite(price) || price <= 0) continue
    points.set(end, price)
  }
  return [...points].sort((a,b) => a[0]-b[0]).slice(0,-1).filter(([end]) => end <= now)
}

// Prefer the same index provider as the live DXY card. Each candidate
// must independently cover at least two full 200-hour EMA windows.
export async function fetchDxy() {
  let best
  const consider = (points,source,url,note) => {
    const end = points.at(-1)?.[0]
    if (points.length < 400 || Date.now() - end >= 96 * hour ||
        (best && best.points.at(-1)[0] >= end)) return
    best = {points,source,url,note,errors:[]}
  }
  try {
    const raw = await getText(sina, {
      timeout: 6000, encoding: 'gb18030', headers: {Referer: 'https://finance.sina.com.cn/'}
    })
    consider(sinaHours(raw, Date.now()), '新浪财经', 'https://finance.sina.com.cn/money/forex/hq/DINIW.shtml',
      'DINIW 美元指数。时间为北京时间收盘，排除尚未由下一根确认的记录。')
    if (best && Date.now() - best.points.at(-1)[0] < hour) return best
  } catch {}
  // A stale source is retained for historical viewing only when the
  // alternate source cannot supply a more recent complete series.
  try {
    const raw = await getText(yahoo, {timeout: 6000})
    consider(yahooHours(raw, Date.now()), 'Yahoo Finance', 'https://finance.yahoo.com/quote/DX-Y.NYB/',
      '备用源 ICE 美元指数 DX-Y.NYB。只计已收盘的小时线，Yahoo 标注该市场延迟 30 分钟。')
  } catch {}
  return best || {points: [], errors: ['美元指数小时线暂不可用或有效收盘样本不足 400 根']}
}
