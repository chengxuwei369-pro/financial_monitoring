// Subscribe like a visible page. No API keys or cached snapshots in the output.
const target = Number(process.argv[2] || 30)
const address = 'http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/events'
const response = await fetch(address, {signal:AbortSignal.timeout(Math.max(60000, target * 6000))})
if (!response.ok) throw Error('本机监控服务无响应')
const quotes = []
let pending = ''
outer: for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
  pending += chunk
  const frames = pending.split('\n\n')
  pending = frames.pop()
  for (const frame of frames) {
    if (!frame.includes('data: ')) continue
    const [event,data] = frame.split('\ndata: ')
    const d = JSON.parse(data)
    if (event === 'event: quote') {
      const age = Date.now()-d.ts
      console.log(new Date(d.ts).toISOString(), d.source, d.price.toFixed(2), d.received-d.ts, age)
      quotes.push({...d,age})
      if (quotes.length >= target) break outer
    } else if (d.errors) console.log(event,d.errors,d.items?.length,d.points?.length,d.close,d.metrics?.map(m=>[m.id,m.value,m.time]))
    else if (event === 'event: fault') console.error(d)
  }
}
function stats(a) {
  a.sort((x,y)=>x-y)
  return {n:a.length,min:a[0],p50:a[Math.floor(a.length/2)],p95:a[Math.ceil(a.length*.95)-1],max:a.at(-1)}
}
console.table({
  '源时间间隔 ms': stats(quotes.slice(1).map((q,i)=>q.ts-quotes[i].ts)),
  '源至服务 ms':stats(quotes.map(q=>q.received-q.ts)),
  '源至本机 SSE 客户端 ms':stats(quotes.map(q=>q.age))
})
