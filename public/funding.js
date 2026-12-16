// Match the four daily observations first. A morning subtotal must never
// substitute for a completed repo day. Weekly averages keep their own dates.
const day=86400000
const num=(v,n=2)=>v.toFixed(n)
const asDay=d=>Date.parse(d+'T00:00:00Z')
const unavailable={headline:'数据还没对齐，暂时不判断资金松紧',lines:['需要核对同一天的利率、利差和两项回购操作，以及最近的准备金周报。下方可以分项查看。']}

export function fundingBrief(charts,now=Date.now()) {
  const {corridor,spread,rrp,srf,reserves}=charts||{}
  if([corridor,spread,rrp,srf,reserves].some(a=>a?.stale||a?.cached||!a?.points?.length))return unavailable
  const rates=corridor.points
  const gaps=new Map(spread.points),cash=new Map(rrp.points),loans=new Map(srf.points)
  if(srf.partial)loans.delete(srf.points.at(-1)[0])
  const observations=rates.filter(([d])=>gaps.has(d)&&cash.has(d)&&loans.has(d))
  const weekly=reserves.points
  if(observations.length<5||weekly.length<2)return unavailable
  const [date,effr,sofr,iorb,,low,high]=observations.at(-1)
  const [week,balance]=weekly.at(-1)
  const [prevWeek,before]=weekly.at(-2)
  const [start,,priorRate,priorIorb]=observations.at(-5)
  const elapsed=now-asDay(date),weekAge=now-asDay(week)
  // Rates and volumes are published on different schedules. Never infer a
  // multi-day pattern from stale, invalid or internally inconsistent rows.
  if(![elapsed,weekAge,balance,before].every(Number.isFinite) ||
    observations.slice(-5).some(([d,e,s,i,r,l,h])=>
      ![asDay(d),e,s,i,r,l,h,gaps.get(d),cash.get(d),loans.get(d)].every(Number.isFinite) ||
      l>=h || cash.get(d)<0 || loans.get(d)<0 || Math.round((s-i)*100)!==gaps.get(d)))return unavailable
  if(elapsed<0||elapsed>5*day||weekAge<0||weekAge>12*day||
    asDay(week)-asDay(prevWeek)!==7*day||asDay(date)-asDay(start)>10*day)return unavailable
  const recent=observations.slice(-3).map(([d])=>d)
  const gap=gaps.get(date),loan=loans.get(date),buffer=cash.get(date)
  const loanHigh=loan>=50,gapHigh=gap>=10,above=effr>high
  const persistent=recent.every(d=>gaps.get(d)>0&&loans.get(d)>=50)
  const rising=recent.every((d,i)=>!i||gaps.get(d)>gaps.get(recent[i-1]))
  const calm=gap<=0 && effr>=low && !above && recent.every(d=>loans.get(d)<50&&gaps.get(d)<=0)
  const reservesDown=balance<before
  let headline
  if(persistent)headline='连续三期借钱相对贵，向美联储借的钱也多'
  else if((loanHigh&&gapHigh)||above)headline='隔夜资金有些紧，还要看能持续几天'
  else if(loanHigh)headline='向美联储借的钱偏多，其他信号还不一致'
  else if(gapHigh||gap>0&&rising)headline='抵押借钱相对变贵了，回购用量还没到观察线'
  else if(calm&&reservesDown&&buffer<1000)headline='借款利率没超过准备金利率，银行准备金在减少'
  else if(calm&&sofr>priorRate)headline='借美元贵了，暂时看不出明显短缺'
  else if(calm)headline='暂时看不出借美元特别紧张'
  else headline='几个信号还不一致，暂时看不清资金松紧'

  const change=(x,y)=>x===y?'维持在 '+num(y)+'%':'从 '+num(x)+'% '+(x<y?'升到 ':'降到 ')+num(y)+'%'
  const spreadText=gap===0?'两者现在一样高。':'借款利率比准备金利率'+(gap>0?'高 ':'低 ')+num(Math.abs(gap)/100)+' 个百分点。'
  const dayText=d=>Number(d.slice(5,7))+'月'+Number(d.slice(8))+'日'
  const first=dayText(start)+'到'+dayText(date)+'，用国债抵押借一晚，年利率'+change(priorRate,sofr)+'。同期，银行把钱放在美联储拿到的年利率'+change(priorIorb,iorb)+'。'+spreadText
  const effrText=above?'银行间隔夜利率已超过目标上限':effr<low?'银行间隔夜利率低于目标下限':'银行间隔夜利率还在目标区间内'
  const borrowed=loan===0?'机构没有通过常备回购借钱':('机构通过常备回购向美联储借了 '+(loan<1?num(loan*10000,0)+' 万美元':num(loan)+' 亿美元'))
  const second=dayText(date)+'，'+effrText+'。'+borrowed+'。'
  const delta=Math.round(Math.abs(balance-before)*1e6)/100
  const third='逆回购里'+(buffer<1000?'只剩 ':'有 ')+num(buffer)+' 亿美元。'+(buffer<1000?'这部分缓冲较少。':'')+
    '银行准备金比前一周'+(delta===0?'没有变化':(reservesDown?'少了 ':'多了 ')+num(delta)+' 亿美元')+'。'
  const watch=persistent?'接下来，看看借款利差和常备回购用量能否一起回落。':'如果连续几天借款利率都高于准备金利率，机构又开始向美联储大额借钱，就更值得留意资金紧张的可能。'
  return {headline,lines:[first,second,third,watch],date,week,partial:srf.partial,
    newer:[corridor,spread,rrp,srf].some(a=>a.points.at(-1)[0]>date)}
}
