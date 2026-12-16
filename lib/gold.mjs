import { getText } from './net.mjs'

const endpoint = 'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD'
export const quoteInterval = 2000

export function parseSwiss(data, received) {
  // The order of venues and tiers changes. Keep exactly one pair of prices.
  const market = data.find(d => d.topo?.platform === 'AT' && d.topo.server === 'AT')
  const book = market?.spreadProfilePrices?.find(p => p.spreadProfile === 'standard')
  if (!book || !Number.isSafeInteger(market.ts) || market.ts < 1e12 ||
      !Number.isFinite(book.bid) || !Number.isFinite(book.ask) ||
      book.bid <= 0 || book.ask < book.bid) throw Error('报价格式异常')
  return { ts: market.ts, received, bid: book.bid, ask: book.ask }
}

export async function swissQuote(signal) {
  const res = await fetch(endpoint, { signal: AbortSignal.any([signal, AbortSignal.timeout(4200)]) })
  if (!res.ok) {
    await res.body?.cancel()
    throw Error('行情源暂不可用')
  }
  const data = await res.json()
  return parseSwiss(data, Date.now())
}

const historyUrl = 'https://vip.stock.finance.sina.com.cn/forex/api/jsonp.php/var%20x=/NewForexService.getMinKline?symbol=fx_sxauusd&scale=1&datalen=3000'
const referenceUrl = 'https://hq.sinajs.cn/list=fx_sxauusd'
const sina = {headers: {Referer:'https://finance.sina.com.cn/'}, encoding:'gb18030', timeout:8000}

export function parseMinutes(raw, now) {
  // Sina time is the start of a minute in Beijing. Require a subsequent
  // observation too, so a delayed partial last candle cannot be finalized.
  const rows = JSON.parse(raw.match(/var x=\((\[[\s\S]*\])\);/)?.[1])
  const observations = new Map()
  for (const {d,o,h,l,c} of rows) {
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:00$/.test(d)) continue
    const start = Date.parse(d.replace(' ','T') + '+08:00')
    const prices = [o,h,l,c].map(Number)
    if (!Number.isFinite(start) || new Date(start+28800000).toISOString().slice(0,19) !== d.replace(' ','T') ||
        start > now || !prices.every(p=>Number.isFinite(p) && p > 0) ||
        Math.min(...prices) !== prices[2] || Math.max(...prices) !== prices[1]) continue
    observations.set(start, [start + 60000, ...prices.map(p=>+p.toFixed(6))])
  }
  const points = [...observations.values()].sort((a,b)=>a[0]-b[0]).slice(0,-1)
  if (!points.length) throw Error('没有已完成的一分钟线')
  return points
}

export function referenceClose(raw, now) {
  const fields = raw.match(/var hq_str_fx_sxauusd="([^"]+)"/)?.[1]?.split(',') ?? []
  const value = Number(fields[3])
  const ts = Date.parse(fields.at(-1) + 'T' + fields[0] + '+08:00')
  if (fields[9] !== '黄金盎司兑美元' || !(value > 0) || !Number.isFinite(value) ||
      !Number.isFinite(ts) || new Date(ts+28800000).toISOString().slice(0,19) !== fields.at(-1)+'T'+fields[0] ||
      ts > now + 60000 || now-ts > 4*86400000) throw Error()
  return { value, ts }
}

export async function fetchHistory() {
  try {
    const {fetchXauMinutes}=await import('./xau-hour.mjs')
    const primary=await fetchXauMinutes()
    if(primary.points?.length && Date.now()-primary.points.at(-1)[0]<=180000)return primary
    const fallback=await sinaHistory()
    if(!primary.points?.length || (fallback.points?.at(-1)[0]||0)>primary.points.at(-1)[0])return fallback
    return primary
  } catch {return sinaHistory()}
}

async function sinaHistory() {
  const read = async (url, parse) => parse(await getText(url,sina),Date.now())
  const [points, close] = await Promise.allSettled([read(historyUrl,parseMinutes),read(referenceUrl,referenceClose)])
  const errors = []
  if (!points.value) errors.push('新浪 XAU/USD 分钟线暂不可用')
  if (!close.value) errors.push('新浪 XAU/USD 昨收暂不可用')
  return {points: points.value, close: close.value, source:'新浪外汇',url:historyUrl,errors}
}
