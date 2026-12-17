import {fetchNews} from '../../lib/news.mjs'
import {fetchLiquidity} from '../../lib/liquidity.mjs'
import {fetchBonds} from '../../lib/yields.mjs'
import {fetchCross} from '../../lib/cross.mjs'
import {createJin10} from '../../lib/jin10.mjs'
import {createQuoteSource} from '../../lib/quote-source.mjs'
import {fetchHistory} from '../../lib/gold.mjs'
import {fetchFed} from '../../lib/fed.mjs'
import {fetchTreasury} from '../../lib/treasury.mjs'
import {fetchDxy} from '../../lib/dxy.mjs'
import {fetchXauHour,fetchXauDay} from '../../lib/xau-hour.mjs'

const jin10 = createJin10()
const quoteSource = createQuoteSource(jin10)
const stream = false
const source = jin10.enabled ? '金十 MCP' : 'Swissquote'

const safe = async (load) => {
  try { return await load() }
  catch { return {errors: ['数据源访问失败']} }
}

function event(name, data) {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
}

export default async () => {
  const started = Date.now()
  const [quote, history, cross, bonds, news, dxy, xauHour, xauDay, fed, treasury, liquidity] =
    await Promise.all([
      safe(() => quoteSource()), safe(fetchHistory), safe(fetchCross), safe(fetchBonds),
      safe(() => fetchNews(undefined, Date.now(), jin10)), safe(fetchDxy), safe(fetchXauHour), safe(fetchXauDay),
      safe(fetchFed), safe(fetchTreasury), safe(fetchLiquidity)
    ])
  const body = [
    event('init', {source, stream, last: null, time: Date.now()}),
    quote?.price ? event('quote', {...quote, source: quote.source || source, received: Date.now()}) : event('fault', '现货行情源暂时不可用'),
    ...[
      ['history', history], ['cross', cross], ['bonds', bonds], ['news', news],
      ['dxy', dxy], ['xauHour', xauHour], ['xauDay', xauDay], ['fed', fed], ['treasury', treasury], ['liquidity', liquidity]
    ].map(([name, data]) => event(name, {...data, checked: data?.checked || Date.now()})),
    event('pulse', Date.now()),
    event('server', {mode: 'netlify-functions', elapsed: Date.now() - started})
  ].flat().join('')
  return {
    statusCode: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    },
    body
  }
}
