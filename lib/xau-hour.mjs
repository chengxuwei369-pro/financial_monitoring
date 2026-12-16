import { getText } from './net.mjs'

const source = '华尔街见闻'
const symbol = 'XAUUSD.OTC'
const market = 'https://api-ddc-wscn.awtmt.com/market/'
const options = {headers: {Referer: 'https://wallstreetcn.com/'}, timeout: 8500}
const candles = seconds => market + `kline?prod_code=${symbol}&tick_count=2000&period_type=${seconds}&fields=tick_at,open_px,close_px,high_px,low_px`
const snapshot = market + `real?prod_code=${symbol}&fields=prod_name,prod_code,preclose_px,update_time`
const validPrice = value => Number.isFinite(value) && value > 0

// The API orders fields independently of the request. tick_at is the start
// of the bar. A later bar from this feed must exist before using a close.
export function parseXauBars(raw, seconds, now = Date.now()) {
  const {code, data} = JSON.parse(raw)
  const series = data?.candle?.[symbol]
  if (code !== 20000 || series?.market_type !== 'forexdata' || series.securities_type !== 'commodity')
    throw Error('品种校验失败')
  const fields = ['tick_at','open_px','high_px','low_px','close_px'].map(key => data.fields.indexOf(key))
  if (fields.includes(-1)) throw Error('行情字段不全')
  const bars = new Map()
  for (const row of series.lines) {
    if (!Array.isArray(row)) continue
    const [t,o,h,l,c] = fields.map(index => row[index])
    if (!Number.isSafeInteger(t) || t <= 0 || t % seconds !== 0 || t * 1000 > now ||
        ![o,h,l,c].every(validPrice) || h < Math.max(o,c) || l > Math.min(o,c)) continue
    const end = (t + seconds) * 1000
    bars.set(end, [end,o,h,l,c])
  }
  const points = [...bars.values()].sort((a,b) => a[0] - b[0]).slice(0, -1)
  if (!points.length) throw Error('待下一根行情确认')
  return points
}

function parsePrevious(raw, now) {
  const {code, data} = JSON.parse(raw)
  const row = data?.snapshot?.[symbol]
  const field = name => row?.[data.fields.indexOf(name)]
  const ts = field('update_time') * 1000
  const value = field('preclose_px')
  if (code !== 20000 || field('prod_name') !== '现货黄金' || field('prod_code') !== symbol ||
      !validPrice(value) || !Number.isSafeInteger(ts) || ts > now || now - ts > 4 * 86_400_000)
    throw Error('昨收校验失败')
  return {value, ts}
}

export async function fetchXauHour(read = getText) {
  const url = candles(3600)
  const note = 'XAUUSD.OTC 现货黄金，按小时收盘计，休市时段不补值。'
  try {
    const bars = parseXauBars(await read(url, options), 3600)
    const points = bars.map(([time,,,,close]) => [time,close])
    return {source, url, note, points, errors: []}
  } catch {
    return {source, url, note, errors: ['华尔街见闻 XAU/USD 小时线暂不可用']}
  }
}

export async function fetchXauMinutes(read = getText) {
  const url = candles(60)
  const [minutes, previous] = await Promise.allSettled([
    read(url, options).then(raw => parseXauBars(raw, 60)),
    read(snapshot, options).then(raw => parsePrevious(raw, Date.now()))
  ])
  const errors = []
  if (!minutes.value) errors.push('华尔街见闻 XAU/USD 分钟线暂不可用')
  if (!previous.value) errors.push('华尔街见闻 XAU/USD 昨收暂不可用')
  return {source, url, points: minutes.value, close: previous.value, errors}
}
