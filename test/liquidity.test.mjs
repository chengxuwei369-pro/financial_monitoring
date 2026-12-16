import test from 'node:test'
import assert from 'node:assert/strict'
import {dailyLiquidityDue,parseFred,parseRepo,buildLiquidity,liquidityLoader} from '../lib/liquidity.mjs'

const today='2026-05-20',prior='2026-05-19'
const now=Date.parse(today+'T20:00:00Z')
const csv=(id,rows)=>'observation_date,'+id+'\n'+rows.join('\n')
const op=(id,extra={})=>({operationId:id,operationDate:today,settlementDate:today,auctionStatus:'Results',
  term:'Overnight',operationType:'Repo',closeTime:'08:30',totalAmtAccepted:2000000,...extra})
const repos=(...operations)=>JSON.stringify({repo:{operations}})
test('FRED 按列名、观察日与单位读取，排除空行与未来日期，保留 0',()=>{
  const data=parseFred(csv('RRPONTSYD',['2026-02-30,30','2026-05-17,','2026-05-18,.',prior+',0',today+',0.329','2026-05-21,10']),'RRPONTSYD',today)
  assert.deepEqual([...data],[[prior,0],[today,3.29]])
  assert.equal(parseFred(csv('WRESBAL',[today+',2992295']),'WRESBAL',today).get(today),2.992295)
  assert.throws(()=>parseFred(csv('SOFR',[today+',3.14']),'EFFR',today))
})
test('走廊用六项相交日期与当日上下限，利差只依赖同日 SOFR 和 IORB',()=>{
  const m=v=>new Map([[prior,v],[today,v]])
  const data={EFFR:new Map([[prior,4.14]]),SOFR:new Map([[prior,4.27],[today,4.14]]),
    IORB:m(4.15),RRPONTSYAWARD:m(4),DFEDTARL:m(4),DFEDTARU:m(4.25)}
  const result=buildLiquidity(data,now)
  assert.deepEqual(result.corridor.points,[[prior,4.14,4.27,4.15,4,4,4.25]])
  assert.deepEqual(result.spread.points,[[prior,12],[today,-1]])
  data.IORB.delete(today)
  assert.deepEqual(buildLiquidity(data,now).spread.points,[[prior,12]])
  assert.equal(result.spread.percentile,null)
  assert.equal(result.reserves,null)
})
test('SRF 汇总同日多场中标额，剔除演练、重复记录、逆回购和定期操作',()=>{
  const data=parseRepo(repos(op('a'),op('a'),op('b',{closeTime:'13:45',totalAmtAccepted:33000000}),
    op('c',{note:'This is a Small Value Exercise (SVE)'}),op('d',{operationType:'Reverse Repo'}),
    op('e',{term:'Term'}),op('f',{auctionStatus:'Announcement'}),op('g',{totalAmtAccepted:null})),today)
  assert.equal(data.count,2)
  assert.deepEqual([...data.entries],[[today,0.35]])
  assert.equal(buildLiquidity({repo:data},now).srf.partial,false)
  const am=parseRepo(repos(op('am')),today)
  assert.equal(buildLiquidity({repo:am},now).srf.partial,true)
})
test('历史分位按同值中点计算，过期周度数据单独标注',()=>{
  const dates=Array.from({length:100},(_,i)=>new Date(now-(115-i)*86400000).toISOString().slice(0,10))
  const rows=new Map(dates.map(d=>[d,3]))
  const chart=buildLiquidity({WRESBAL:rows},now).reserves
  assert.equal(chart.percentile,50)
  assert.equal(chart.stale,true)
})
test('部分数据源读取失败时只标记受影响图表，缓存保留上次检查时间',async()=>{
  let time=now
  const load=liquidityLoader(async url=>{
    if(url.includes('/rp/'))return repos(op('a'))
    const id=url.split('=').at(-1)
    if(id==='SOFR' && time>now)throw Error()
    return csv(id,[today+','+(id==='DFEDTARU'?5:4)])
  },()=>time)
  const good=await load()
  assert.deepEqual(good.errors,[])
  time+=900000
  const next=await load()
  assert.equal(next.charts.spread.cached,true)
  assert.equal(next.charts.corridor.checked,now)
  assert.equal(next.charts.rrp.cached,false)
  assert.equal(next.charts.reserves.checked,time)
  assert.match(next.errors[0],/SOFR/)
})

test('北京时间每天七点检查，休眠错过后补查，失败一小时后重试',()=>{
  const t=Date.parse('2026-12-16T07:00:00+08:00')
  assert.equal(dailyLiquidityDue(undefined,t-1),false)
  assert.equal(dailyLiquidityDue(t-1,t),true)
  assert.equal(dailyLiquidityDue(t,t+3600000),false)
  assert.equal(dailyLiquidityDue(t,t+3599999,true),false)
  assert.equal(dailyLiquidityDue(t,t+3600000,true),true)
  assert.equal(dailyLiquidityDue(t,t+86400000+300000),true)
})
test('跨过日检时间后重新读取，不能只刷新检查时间',async()=>{
  let time=Date.parse('2026-12-16T06:59:58+08:00')
  let reads=0
  const load=liquidityLoader(async url=>{
    reads++
    if(url.includes('/rp/'))return repos(op('a'))
    const id=url.split('=').at(-1)
    return csv(id,[today+','+(id==='DFEDTARU'?5:4)])
  },()=>time)
  await load()
  const n=reads
  time+=1000
  await load()
  assert.equal(reads,n)
  time+=1000
  await load()
  assert.equal(reads,n*2)
})
