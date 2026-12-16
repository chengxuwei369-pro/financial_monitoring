import {getText} from './net.mjs'

const day=86400000
const eastern=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York'})
const csvIds=['EFFR','SOFR','IORB','RRPONTSYAWARD','DFEDTARL','DFEDTARU','RRPONTSYD','WRESBAL']
const repoUrl='https://markets.newyorkfed.org/api/rp/repo/all/results/last/999.json'
function validDate(s,today){
  return /^\d{4}-\d\d-\d\d$/.test(s) && s>='2021-01-01' && s<=today &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
}

export function parseFred(raw,id,today){
  const [head,...lines]=raw.trim().split(/\r?\n/)
  if (head!=='observation_date,'+id) throw Error('序列不匹配')
  const rows=new Map()
  for(const line of lines){
    const [date,v]=line.split(',')
    if(!validDate(date,today)|| !/^-?\d+(?:\.\d+)?$/.test(v))continue
    const value=Number(v)
    if(!Number.isFinite(value)||value<0)continue
    // FRED reports balances in millions and ON RRP in billions of dollars.
    if(id==='WRESBAL'&&value>0)rows.set(date,value/1e6)
    else if(id==='RRPONTSYD')rows.set(date,+(value*10).toFixed(3))
    else if(value<=30 && id!=='WRESBAL')rows.set(date,value)
  }
  if(!rows.size)throw Error('没有有效记录')
  return new Map([...rows].sort(([a],[b])=>a.localeCompare(b)))
}

// Include all collateral classes. A term repo or a test trade is not SRF usage.
export function parseRepo(raw,today) {
  const seen=new Set(),dates=new Map()
  for(const op of JSON.parse(raw).repo.operations){
    const {operationId:id,operationDate:d,totalAmtAccepted:amount,closeTime:close}=op
    if(!validDate(d,today) || !id || seen.has(id) || op.operationType!=='Repo' ||
      op.term!=='Overnight'||op.settlementDate!==d || op.auctionStatus!=='Results' ||
      /small value exercise|\bSVE\b|test operation/i.test(op.note) ||
      !/^\d\d:\d\d$/.test(close)||!Number.isSafeInteger(amount)||amount<0)continue
    seen.add(id)
    const entry=dates.get(d)||{total:0,count:0,close:''}
    entry.total+=amount
    entry.count++
    if(close>entry.close)entry.close=close
    dates.set(d,entry)
  }
  const sorted=[...dates].sort(([a],[b])=>a.localeCompare(b))
  if(!sorted.length)throw Error('缺少操作记录')
  // A count-limited response can truncate the oldest operation day.
  if(sorted.length>1)sorted.shift()
  return {entries:new Map(sorted.map(([d,r])=>[d,r.total/1e8])),...sorted.at(-1)[1]}
}

function chart(rows,days,now,weekly=false){
  const end=rows.at(-1)?.[0]
  if(!end)return null
  const cutoff=Date.parse(end)-days*day
  const values=rows.map(r=>r[1])
  const last=values.at(-1)
  const rank=values.filter(v=>v<last).length + values.filter(v=>v===last).length/2
  return {points:rows.filter(([d])=>Date.parse(d)>=cutoff),
    from:rows[0][0],count:rows.length,percentile:rows.length>=30?Math.round(100*rank/rows.length):null,
    stale:now-Date.parse(end)>(weekly?12:5)*day}
}

export function buildLiquidity(data,now) {
  const {EFFR,SOFR,IORB,RRPONTSYAWARD:award,DFEDTARL:lo,DFEDTARU:hi,RRPONTSYD:rrp,WRESBAL:reserves,repo}=data
  const spread=[],corridor=[]
  for(const [d,v] of SOFR||[]){
    if(IORB?.has(d))spread.push([d,Math.round((v-IORB.get(d))*100)])
  }
  for(const [d,v] of EFFR||[]){
    const rest=[SOFR,IORB,award,lo,hi].map(m=>m?.get(d))
    if(rest.every(Number.isFinite)&&rest[3]<rest[4])corridor.push([d,v,...rest])
  }
  const srf=chart([...(repo?.entries||[])],730,now)
  if(srf) {
    srf.sessions=repo.count
    srf.close=repo.close
    srf.partial=repo.close<'12:00'
    if(srf.partial)srf.percentile=null
  }
  return {
    corridor:chart(corridor,183,now),spread:chart(spread,365,now),
    rrp:chart([...(rrp||[])],730,now),srf,reserves:chart([...(reserves||[])],730,now,true)
  }
}

// Retry individual missing series without re-downloading successful ones.
export function liquidityLoader(read=getText,clock=Date.now,workers=3) {
  const cache=new Map()
  return async ()=>{
    const now=clock(),today=eastern.format(now)
    const data={},errors=[],failed=new Set()
    const ids=[...csvIds,'repo']
    async function worker(){
      while(ids.length) {
        const id=ids.shift()
        const prior=cache.get(id)
        if(prior && !dailyLiquidityDue(prior.checked,now) && now-prior.checked<14*60000){data[id]=prior.series;continue}
        try {
          const raw=await read(id==='repo'?repoUrl:'https://fred.stlouisfed.org/graph/fredgraph.csv?id='+id,{timeout:12000})
          const series=id==='repo'?parseRepo(raw,today):parseFred(raw,id,today)
          cache.set(id,{checked:now,series})
          data[id]=series
        }catch{
          failed.add(id)
          if(prior)data[id]=prior.series
          errors.push((id==='repo'?'纽约联储回购':id)+'读取失败'+(prior?'，保留上次数据':''))
        }
      }
    }
    await Promise.all(Array.from({length:workers},worker))
    const charts=buildLiquidity(data,now)
    const deps={corridor:csvIds.slice(0,6),spread:['SOFR','IORB'],rrp:['RRPONTSYD'],srf:['repo'],reserves:['WRESBAL']}
    for(const [key,ids] of Object.entries(deps)) {
      if(charts[key]){
        charts[key].checked=Math.min(...ids.map(id=>cache.get(id).checked))
        charts[key].cached=ids.some(id=>failed.has(id))
      }else if(!ids.some(id=>failed.has(id)))errors.push('缺少同日数据 · '+ids.join('/'))
    }
    return {charts,errors}
  }
}
export const fetchLiquidity=liquidityLoader()

export function withHistory(result,history){
  const charts={...result.charts}
  let used=false
  for(const [name,chart] of Object.entries(history)){
    if(!charts[name]?.points?.length && chart?.points?.length){
      charts[name]={...chart,cached:true}
      used=true
    }
  }
  return used?{...result,charts,errors:['官方源部分读取失败，缺项仅展示上次保存的历史数据。']}:result
}

// Shanghai 07:00 falls after the US afternoon publications in both seasons.
// Use a local-day boundary so a sleeping Mac can catch up on wake.
export function dailyLiquidityDue(last, now=Date.now(), failed=false) {
  const morning=Math.floor((now+8*3600000)/day)*day-3600000
  return now>=morning && (!last || last<morning || (failed && now-last>=3600000))
}
