// https://twelvedata.com/docs/websocket/websocket-getting-started
const endpoint = 'wss://ws.twelvedata.com/v1/quotes/price'
const symbol = 'XAU/USD'

function positive(n) {
  return Number.isFinite(n) && n > 0
}

function quoteFrom(data, received) {
  if (data.symbol !== symbol || (data.currency && data.currency !== 'USD')) return
  if (data.type && !/^(physical currency|commodity|precious metal|forex)$/i.test(data.type)) return
  if (data.currency_base && !/^(gold spot|gold|xau)$/i.test(data.currency_base)) return
  const {timestamp, price, bid, ask} = data
  // Only the feed timestamp represents the age of the price. In particular,
  // an initial snapshot can predate the connection when markets are closed.
  const ts = Math.trunc(timestamp * 1000)
  if (!positive(timestamp) || ts > received + 120_000 || !positive(price)) return
  const result = {ts, received, price}
  if (positive(bid) && positive(ask) && bid <= ask) Object.assign(result, {bid, ask})
  return result
}

// One server-side connection. The caller owns backoff and source fallback.
export async function streamTwelve({signal, onQuote, onUnavailable}) {
  if (signal?.aborted) return
  const key = process.env.TWELVE_DATA_API_KEY?.trim()
  if (!key) throw new Error('未配置 Twelve Data 行情密钥')
  return new Promise((resolve, reject) => {
    let socket, heartbeat, deadline
    let stopped = false
    let subscribed = false
    const abort = () => finish()

    function finish(message) {
      if (stopped) return
      stopped = true
      clearInterval(heartbeat)
      clearTimeout(deadline)
      signal?.removeEventListener('abort', abort)
      try { socket?.close() } catch {}
      if (!message) return resolve()
      // Upstream errors and close reasons can contain request details.
      reject(new Error(message))
      try { onUnavailable?.() } catch {}
    }

    function watch(ms) {
      clearTimeout(deadline)
      deadline = setTimeout(() => finish('Twelve Data 行情连接超时'), ms)
    }

    function send(event) {
      try { socket.send(JSON.stringify(event)) }
      catch { finish('Twelve Data 行情连接中断') }
    }

    try {
      // Node 24 supports WebSocketInit headers. Keep credentials out of URLs.
      socket = new WebSocket(endpoint, {headers: {'X-TD-APIKEY': key}})
    } catch {
      return finish('无法建立 Twelve Data 行情连接')
    }
    signal?.addEventListener('abort', abort, {once: true})
    watch(15_000)
    socket.onerror = socket.onclose = () => finish('Twelve Data 行情连接中断')
    socket.onopen = () => {
      if (stopped) return
      heartbeat = setInterval(() => send({action: 'heartbeat'}), 10_000)
      send({action: 'subscribe', params: {symbols: symbol}})
    }
    socket.onmessage = ({data}) => {
      if (stopped) return
      const received = Date.now()
      try {
        const event = JSON.parse(data)
        if (event.event === 'error' || ['failed', 'error'].includes(event.status)) {
          return finish('Twelve Data 订阅失败，请检查密钥和行情权限')
        }
        if (event.event === 'subscribe-status') {
          if (!event.success?.some(item => item.symbol === symbol)) {
            return finish('Twelve Data 未接受 XAU/USD 订阅')
          }
          subscribed = true
        } else if (event.event === 'price') {
          const quote = quoteFrom(event, received)
          if (!quote) return
          subscribed = true
          onQuote(quote)
        } else if (event.event !== 'heartbeat') return
        if (!stopped && subscribed) watch(35_000)
      } catch {
        finish('Twelve Data 行情消息处理失败')
      }
    }
  })
}
