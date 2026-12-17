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
function readBars(raw, seconds, now) {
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
  return [...bars.values()].sort((a,b) => a[0] - b[0])
}

export function parseXauBars(raw, seconds, now = Date.now()) {
  const points = readBars(raw,seconds,now).slice(0,-1)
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
    return {source, url, note, points, bars:bars.slice(-500), errors: []}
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

// Daily timestamps identify trading dates, not the moment of settlement.
// Require a subsequent session and both month boundaries for a monthly bar.
export function calendarBars(raw, now=Date.now()) {
  const day=86400000
  const rows=readBars(raw,86400,now).map(([end,...ohlc])=>[end-day,...ohlc])
  if(rows.length<2)throw Error('缺少日线')
  const active=rows.pop()[0]
  const month=t=>new Date(t).toISOString().slice(0,7)
  const months=[]
  for(const [t,o,h,l,c] of rows){
    const last=months.at(-1)
    if(!last||month(last[0])!==month(t))months.push([t,o,h,l,c])
    else {
      last[2]=Math.max(last[2],h)
      last[3]=Math.min(last[3],l)
      last[4]=c
    }
  }
  months.shift()
  if(months.length&&month(months.at(-1)[0])===month(active))months.pop()
  return {points:rows.slice(-500),months,active}
}

export async function fetchXauDay(read=getText){
  const url=candles(86400)
  try {
    return {source,url,...calendarBars(await read(url,options)),errors:[]}
  }catch{
    return {source,url,errors:['华尔街见闻 XAU/USD 日线暂不可用']}
  }
}
