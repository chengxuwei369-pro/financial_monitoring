import {ageStatus} from '../public/monitor.js'

const endpoint = symbols => 'https://api-ddc-wscn.awtmt.com/market/real?prod_code='+symbols+'&fields=prod_name,prod_code,preclose_px,update_time,last_px'
export const spotURL=endpoint('XAUUSD.OTC')
const names={'DXY.OTC':'美元指数','USDJPY.OTC':'美元/日元','USDCNY.OTC':'在岸人民币','USDCNH.OTC':'离岸人民币'}
const fxURL=endpoint(Object.keys(names).join(','))

async function snapshot(url,signal){
  const res=await fetch(url,{signal,headers:{Referer:'https://wallstreetcn.com/'}})
  if(!res.ok)throw Error('行情不可用')
  return res.json()
}
function read({code,data},symbol,name,received){
  const field=k=>data?.snapshot?.[symbol]?.[data.fields.indexOf(k)]
  const price=field('last_px'),ts=field('update_time')*1000
  if(code!==20000||field('prod_name')!==name||field('prod_code')!==symbol||
     !Number.isFinite(price)||price<=0||!Number.isSafeInteger(ts)||ts<1e12||ts>received+1000)return null
  return {price,ts,received,source:'华尔街见闻'}
}
export function normalize(q){
  const price=q.price??(q.bid+q.ask)/2
  if(!Number.isFinite(price)||price<=0||ageStatus(q,Date.now())==='clock')throw Error('无效报价')
  return {...q,price}
}
export async function cloudQuote(primary,signal){
  const options=[
    primary(signal).then(normalize),
    snapshot(spotURL,signal).then(data=>normalize(read(data,'XAUUSD.OTC','现货黄金',Date.now())))
  ]
  try {
    return await Promise.any(options.map(async pending=>{
      const q=await pending
      if(ageStatus(q,Date.now())!=='fresh')throw Error('延迟')
      return q
    }))
  } catch {
    return (await Promise.allSettled(options)).map(r=>r.value).filter(Boolean).sort((a,b)=>b.ts-a.ts)[0]
  }
}
export async function cloudCross(primary){
  const first=await primary()
  if(first.metrics.length===4)return first
  try {
    const raw=await snapshot(fxURL,AbortSignal.timeout(4500))
    const metrics=[...first.metrics]
    for(const [symbol,label] of Object.entries(names)){
      const id=symbol.split('.')[0].toLowerCase()
      const q=read(raw,symbol,label,Date.now())
      const prevClose=raw.data?.snapshot?.[symbol]?.[raw.data.fields.indexOf('preclose_px')]
      if(!q||!Number.isFinite(prevClose)||prevClose<=0||metrics.some(m=>m.id===id))continue
      const change=q.price-prevClose
      metrics.push({id,label,unit:({dxy:"点",usdjpy:"日元"})[id]||"元",value:q.price,prevClose,change,pct:change*100/prevClose,time:new Date(q.ts).toISOString(),
        source:q.source,url:fxURL,note:'日变化相对华尔街见闻昨收 '+prevClose})
    }
    return {metrics,errors:metrics.length===4?[]:first.errors}
  }catch{return first}
}
