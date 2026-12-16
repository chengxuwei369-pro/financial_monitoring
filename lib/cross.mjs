import { getText } from './net.mjs'

// Use the same symbols as the individual Sina FX pages. In particular, the
// legacy USDCNY feed has a different close from the fx_susdcny quote.
const instruments = [
  {id: 'dxy', symbol: 'DINIW', label: '美元指数', unit: '点', name: '美元指数', basis: 'DINIW 指数'},
  {id: 'usdjpy', symbol: 'fx_susdjpy', label: '美元兑日元', unit: '日元', name: '美元兑日元', basis: '美元兑日元即期'},
  {id: 'usdcny', symbol: 'fx_susdcny', label: '在岸人民币', unit: '元', name: '在岸人民币', basis: '新浪计算的在岸参考价'},
  {id: 'usdcnh', symbol: 'fx_susdcnh', label: '离岸人民币', unit: '元', name: '离岸人民币', basis: '香港离岸人民币'}
]

const quotesUrl = 'https://hq.sinajs.cn/list=' + instruments.map(i => i.symbol).join(',')

function sourceTime(date, clock) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}:\d{2}$/.test(clock)) return null
  const local = `${date}T${clock}`
  const timestamp = Date.parse(local + '+08:00')
  if (!Number.isFinite(timestamp) || timestamp > Date.now() + 120_000) return null
  // Date.parse can silently roll an invalid day into the following month.
  if (new Date(timestamp + 8 * 3600_000).toISOString().slice(0, 19) !== local) return null
  return new Date(timestamp).toISOString()
}

export function parseCross(text) {
  const metrics = []
  const errors = []
  const rows = new Map()
  for (const [, symbol, csv] of text.matchAll(/var\s+hq_str_(\w+)\s*=\s*"([^"\r\n]*)"/g)) {
    rows.set(symbol, csv.split(','))
  }
  for (const {id, symbol, label, unit, name, basis} of instruments) {
    const fields = rows.get(symbol) ?? []
    // Sina quotes show price at [8], not the buy/sell prices at [1] and [2].
    // Both the short DINIW row and extended FX rows end in a Beijing date.
    const value = Number(fields[8])
    const prevClose = Number(fields[3])
    const time = sourceTime(fields.at(-1), fields[0])
    if (!time || !fields[9]?.startsWith(name) ||
        ![value, prevClose].every(n => Number.isFinite(n) && n > 0)) {
      errors.push(`新浪财经 · ${label}报价、昨收或时间无效`)
      continue
    }
    const change = Number((value - prevClose).toFixed(10))
    metrics.push({
      id, label, value, unit, prevClose, change,
      pct: Number((100 * change / prevClose).toFixed(6)),
      time, source: '新浪财经',
      url: `https://finance.sina.com.cn/money/forex/hq/${symbol.replace('fx_s', '').toUpperCase()}.shtml`,
      note: `${basis}，日涨跌相对新浪昨收 ${prevClose}，行情可能延迟。`
    })
  }
  return {metrics, errors}
}

export async function fetchCross() {
  try {
    const text = await getText(quotesUrl, {
      headers: {Referer: 'https://finance.sina.com.cn/'},
      encoding: 'gb18030',
      timeout: 8000
    })
    return parseCross(text)
  } catch {
    return {metrics: [], errors: ['新浪财经美元指数及汇率暂时无法获取']}
  }
}
