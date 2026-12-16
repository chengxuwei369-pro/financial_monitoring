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
import {fetchXauHour} from '../../lib/xau-hour.mjs'

const jin10 = createJin10()
const quoteSource = createQuoteSource(jin10)
const source = jin10.enabled ? '金十 MCP' : 'Swissquote'

const safe = async load => {
  try {
    const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 6500))
    return await Promise.race([load(), timeout])
  }
  catch { return {errors: ['数据源访问失败']} }
}

const event = (name, data) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

export async function onRequestGet(context) {
  const started = Date.now()
  const signal = context.request.signal
  const encoder = new TextEncoder()
  const body = new ReadableStream({
    async start(controller) {
      controller.enqueue(encoder.encode(event('init', {source, stream: false, last: null, time: Date.now()})))
      const [quote, history, cross, bonds, news, dxy, xauHour, fed, treasury, liquidity] =
        await Promise.all([
          safe(() => quoteSource(signal)), safe(fetchHistory), safe(fetchCross), safe(fetchBonds),
          safe(() => fetchNews(undefined, Date.now(), jin10)), safe(fetchDxy), safe(fetchXauHour),
          safe(fetchFed), safe(fetchTreasury), safe(fetchLiquidity)
        ])
      const rest = [
        quote?.price
          ? event('quote', {...quote, source: quote.source || source, received: Date.now()})
          : event('fault', '现货行情源暂时不可用'),
        ...[
          ['history', history], ['cross', cross], ['bonds', bonds], ['news', news],
          ['dxy', dxy], ['xauHour', xauHour], ['fed', fed], ['treasury', treasury], ['liquidity', liquidity]
        ].map(([name, data]) => event(name, {...data, checked: data?.checked || Date.now()})),
        event('pulse', Date.now()),
        event('server', {mode: 'edgeone-cloud-function', elapsed: Date.now() - started})
      ].join('')
      controller.enqueue(encoder.encode(rest))
      controller.close()
    }
  })
  return new Response(body, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*'
    }
  })
}
