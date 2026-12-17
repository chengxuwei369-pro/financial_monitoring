import {cloudQuote,cloudCross} from '../../lib/cloud-market.mjs'
import {fetchNews} from '../../lib/news.mjs'
import {liquidityLoader,withHistory} from '../../lib/liquidity.mjs'
import history from '../../lib/liquidity-history.json' with {type:'json'}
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
const source = jin10.enabled ? '金十 MCP' : 'Swissquote'

// Bound the whole set by one request deadline, independent of the news queue.
const fetchLiquidity=liquidityLoader(async url=>{
  const response=await fetch(url,{signal:AbortSignal.timeout(14500)})
  if(!response.ok)throw Error('官方数据不可用')
  return response.text()
},Date.now,9)
const cache=new Map()
const feeds={
  history:[fetchHistory,30000],cross:[()=>cloudCross(fetchCross),30000],bonds:[fetchBonds,30000],
  news:[()=>fetchNews(undefined,Date.now(),jin10),60000],dxy:[fetchDxy,180000],
  xauDay:[fetchXauDay,600000],xauHour:[fetchXauHour,180000],fed:[fetchFed,180000],treasury:[fetchTreasury,180000],
  liquidity:[fetchLiquidity,900000]
}
async function load(name){
  const [read,ttl]=feeds[name]
  const prior=cache.get(name)
  if(prior && Date.now()-prior.checked<ttl-6500)return prior
  let timer
  try {
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),20000)})
    const result={...await Promise.race([read(),timeout]),checked:Date.now()}
    if(name==='liquidity'||!result.errors?.length)cache.set(name,result)
    return result
  }catch{return {errors:['数据源访问失败'],checked:Date.now()}}
  finally{clearTimeout(timer)}
}

export function onRequestGet({request}){
  const abort=new AbortController()
  const signal=abort.signal
  const cancel=()=>abort.abort()
  request.signal?.addEventListener('abort',cancel,{once:true})
  const encoder=new TextEncoder()
  const body=new ReadableStream({
    cancel,
    async start(controller){
      const send=(name,data)=>{
        if(!signal.aborted)controller.enqueue(encoder.encode('event: '+name+'\ndata: '+JSON.stringify(data)+'\n\n'))
      }
      controller.enqueue(encoder.encode('retry: 500\n\n'))
      send('init',{source,stream:false,cloud:true,time:Date.now()})
      const tasks=Object.keys(feeds).map(async name=>{
        const result=await load(name)
        send(name,name==='liquidity'?withHistory(result,history):result)
      })
      const end=Date.now()+23500
      let last=0
      while(!signal.aborted && Date.now()<end){
        const begin=Date.now()
        const tick=AbortSignal.any([signal,AbortSignal.timeout(Math.max(1,Math.min(4000,end-begin)))])
        const q=await cloudQuote(quoteSource,tick)
        if(!q)send('fault','现货行情源暂时不可用')
        else if(q.ts>last){send('quote',q);last=q.ts}
        send('pulse',Date.now())
        await new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.min(end-Date.now(),begin+2000-Date.now()))))
      }
      await Promise.all(tasks)
      if(!signal.aborted){
        send('complete',Date.now())
        controller.close()
      }
      request.signal?.removeEventListener('abort',cancel)
    }
  })
  return new Response(body,{headers:{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store, no-transform'}})
}
