import {fundingBrief} from './funding.js'
import {$,color,fmt,sign,link,when,showSheet,icon} from './ui.js'

const blue='var(--blue, #74bafa)', gold='var(--gold)', red='var(--up)', green='var(--down)'
const rates=[['EFFR',blue],['SOFR',gold],['IORB',red],['ON RRP',green]]
const specs={
  corridor:{title:'利率走廊',unit:'%',digits:2,period:'半年',
    subtitle:'蓝色带代表美联储的联邦基金利率目标区间。',
    ids:['EFFR','SOFR','IORB','RRPONTSYAWARD','DFEDTARL','DFEDTARU'],
    info:'EFFR 是有效联邦基金利率，SOFR 是以美国国债抵押的隔夜融资利率。IORB 是准备金余额利率，ON RRP 是隔夜逆回购操作利率。蓝色带按当日联邦基金目标上下限绘制，只比较六项均已发布的同一天。',
    plain:'美联储用利率走廊引导短期资金价格。蓝线和黄线越靠近蓝色带上沿，说明当时借钱相对越贵。看跨月变化时，也要看目标区间有没有跟着上移。'},
  spread:{title:'SOFR − IORB 利差',subtitle:'隔夜抵押借款利率减去准备金利率',unit:'bp',digits:0,period:'1 年',
    refs:[[0,gold,'0＝两种利率持平'],[10,red,'10bp 观察线']],ids:['SOFR','IORB'],
    info:'同日 SOFR 减 IORB，换算为基点。1 bp 等于 0.01 个百分点。利差为正时，隔夜抵押融资成本高于准备金利率。单日上升也可能与季末或结算需求有关。',
    plain:'拿国债抵押借一晚的钱，要比银行把钱放在美联储多付多少利息？利差转正又连续走高，可能是短期资金变紧了。只高一天，也可能是月底结算的影响。'},
  rrp:{title:'隔夜逆回购用量',subtitle:'ON RRP · 机构在美联储隔夜存放的资金',unit:'亿美元',digits:2,period:'2 年',
    refs:[[1000,gold,'1000亿＝缓冲观察线']],ids:['RRPONTSYD'],
    info:'美联储通过隔夜逆回购吸收的资金，按美国国债抵押品统计。数值降低说明存放在这项工具中的钱变少，资金也可能转投其他短期资产。',
    plain:'可以把它看成机构临时存放闲钱的地方。余额越低，能从这里转出来的钱就越少。钱也可能转去买了短期国债，所以还得看看银行准备金有没有一起减少。'},
  srf:{title:'常备回购用量',subtitle:'SRF · 机构向美联储抵押借入的隔夜资金',unit:'亿美元',digits:2,period:'2 年',
    refs:[[50,red,'50亿＝警报线']],ids:[],
    info:'汇总纽约联储同一操作日各场常备隔夜回购的中标金额，包含国债、机构债及机构抵押贷款支持证券。按操作编号去重，排除测试和定期操作。仅有上午结果时显示已公布的小计。',
    plain:'机构把债券抵押给美联储，借一晚的钱。用量突然增大，说明那天向美联储借的钱变多了。偶尔冲高可能是月底周转，连续多天偏高才更值得留意。'},
  reserves:{title:'银行准备金',subtitle:'银行等机构在美联储的准备金周均余额',unit:'万亿美元',digits:3,period:'2 年',
    refs:[[3,gold,'3万亿＝观察线'],[2.8,red,'2.8万亿＝敏感区']],ids:['WRESBAL'],
    info:'取美联储 H.4.1 截至周三的一周平均余额。与 13 周前同一周三对照。银行对准备金的需求会变化，某个余额不能单独判断准备金是否充足。',
    plain:'这是银行放在美联储、可用于日常转账结算的钱。余额持续下降时，银行周转的余地可能变小。再对照上面的利差和回购用量，看看借钱有没有变贵。'}
}
const day=86400000
const number=(k,n)=>k==='spread'?sign(n,0):fmt(n,specs[k].digits)
const plots=new Map()
let feed,focusRate=0
function observation(k,a) {
  const last=a.points.at(-1), [date,v]=last
  if(k==='corridor'){
    const [low,high]=last.slice(5)
    const place=v<low?'低于目标区间':v>high?'高于目标区间':'在目标区间内'
    const d=Math.round((high-v)*100)
    return 'EFFR '+place+'，'+(d===0?'与上限相同':(d>0?'距上限 ':'高出上限 ')+Math.abs(d)+' bp')
  }
  if(k==='spread')return v===0?'隔夜借款和准备金利率一样高':'隔夜借钱的利率比准备金利率'+(v>0?'高 ':'低 ')+Math.abs(v)+' bp'
  if(k==='rrp')return v<100?'机构隔夜存放的资金不足 100 亿美元':v<1000?'隔夜存放的资金低于 1000 亿美元参考线':'隔夜存放的资金还有 '+fmt(v,0)+' 亿美元'
  if(k==='srf'){
    const recent=a.points.filter(([d])=>Date.parse(date)-Date.parse(d)<30*day)
    const peak=recent.reduce((x,y)=>x[1]>y[1]?x:y)
    return (a.partial?'当日仍在汇总，':v>=50?'已到警报线，':'')+'近 30 天最高借了 '+fmt(peak[1])+' 亿美元'
  }
  const prior=a.points.find(([d])=>Date.parse(date)-Date.parse(d)===91*day)
  if(!prior)return '缺少 13 周前的同周数据'
  const change=(v-prior[1])*10000
  return (v<3?'低于':'达到')+' 3 万亿参考线，近 13 周'+(Math.abs(change)<.005?'持平':(change>0?'多了 ':'少了 ')+fmt(Math.abs(change),1)+' 亿')
}
function details(k){
  const s=specs[k],a=feed?.charts?.[k]
  const links=s.ids.map(id=>link('https://fred.stlouisfed.org/series/'+id,id)).join('　')
  showSheet(s.title,`<p>${s.info}</p>
    ${a&&k==='corridor'?'<p>'+rates.map(([name],i)=>name+' '+fmt(a.points.at(-1)[i+1])+'%').join(' · ')+'</p>':''}
    ${a?`<p>数据截至美东 ${a.points.at(-1)[0]}，北京时间 ${when(a.checked)} 检查。历史样本自 ${a.from} 起共 ${a.count} 期。${k==='srf'?'最近一天已公布 '+a.sessions+' 场，最后一场美东 '+a.close+' 截止。':''}</p>`:''}
    <p>分位取历史中低于该值的比例，同值按一半计入。少于 30 期或当日回购仍在汇总时不显示。图表按有数据的观察日排列。警报线和敏感区均为自定义参考，未设主动提醒。</p>
    <h3>原始数据</h3>${links||link('https://www.newyorkfed.org/markets/desk-operations/repo','纽约联储回购操作')}`)
}
$('liqInfo').onclick=()=>showSheet('美元流动性',`<h3>先看资金成本，再看资金用量</h3>
  <p>利率走廊里，EFFR 越接近上限，说明当天联邦基金的借款成本在目标区间中相对较高。利差越大，用国债抵押借钱相对准备金利率就越贵。</p>
  <p>逆回购看存放了多少钱，常备回购看借入了多少钱。准备金看银行体系在美联储的余额。它们需要结合政策、季末结算和市场需求一起看。</p>
  <p><span class="up">红色表示数值上升</span>，<span class="down">绿色表示数值下降</span>。利率走廊的四条曲线按图例区分，虚线为参考位。资金松紧需要结合多项数据判断。</p>
  <h3>数据怎么更新</h3><p>本地服务运行时，每天北京时间 07:00 自动检查，错过后唤醒补查。页面打开时每 15 分钟再核对一次。利率和回购按公布日更新，银行准备金按官方周报更新，休市期间保留最近的观察日。日期按美东观察日，检查时间为北京时间。各项发布日期不同，派生值只用同日数据。点按或沿图滑动查看历史值。</p>
  <p>虚线采用参考图中的观察值，均为自定义对照线。美联储的目标区间以蓝色带表示。各项数据本身无法确认 QE 或预测金价。</p>
  ${link('https://fred.stlouisfed.org/','圣路易斯联储 FRED')}　${link('https://www.newyorkfed.org/markets/desk-operations/repo','纽约联储')}`)

function render(k) {
  const s=specs[k],a=feed?.charts?.[k],el=$(k)
  const head=`<div class="section-title"><h2>${s.title}</h2><button class="method">${k==='srf'?'纽约联储':'FRED'} · ${k==='reserves'?'周度':'日度'}<i>${icon('right')}</i></button></div><p class="liq-sub">${s.subtitle}</p>`
  el.onclick=e=>{
    if(e.target.closest('.method,.liq-date'))return details(k)
    const button=e.target.closest('[data-rate]')
    if(!button)return
    const field=Number(button.dataset.rate)
    focusRate=field===focusRate?0:field
    for(const b of el.querySelectorAll('[data-rate]')){
      b.setAttribute('aria-pressed',String(Number(b.dataset.rate)===focusRate))
    }
    el.querySelector('.rate-help').textContent=rateHint()
    draw(k)
  }
  plots.delete(k)
  if(!a){
    el.innerHTML=head+'<p class="explain liq-empty">'+(feed?'数据暂时不足，稍后自动重试。':'正在读取官方数据…')+'</p>'
    return
  }
  const points=a.points,last=points.at(-1),v=last[1],corr=k==='corridor'
  const diff=points.length>1&&!a.partial?v-points.at(-2)[1]:null
  const rate=corr||k==='spread'
  const valueDiff=diff==null?null:rate?Math.round(diff*(corr?100:1)):+diff.toFixed(s.digits)
  const delta=valueDiff==null?(a.partial?'当日小计':''):(k==='reserves'?'较上周 ':'较上期 ')+sign(valueDiff,rate?0:s.digits)+(rate?' bp':' '+s.unit)
  const legend=corr?`<div class="liq-rates" role="group" aria-label="突出显示一条利率曲线">${rates.map(([id,c],i)=>`<button data-rate="${i+1}" style="--trace:${c}" aria-pressed="${i+1===focusRate}"><span>${id}</span><b>${fmt(last[1+i])}%</b></button>`).join('')}</div><p class="rate-help" aria-live="polite">${rateHint()}</p>`:''
  const pct=a.percentile
  const rank=pct==null?'暂不计算分位':`<span>${corr?'EFFR · ':''}${a.from.slice(0,4)} 年以来分位</span><i style="--pct:${pct}%"></i><b>${pct}%</b>`
  const checked=new Date(a.checked+28800000).toISOString().slice(0,16).replace('T',' ')
  const note=corr?' · 目标区间 '+fmt(last[5])+'%–'+fmt(last[6])+'%':k==='reserves'?' · 周度均值':k==='srf'?' · 已公布 '+a.sessions+' 场':''
  el.innerHTML=head+`<div class="liq-numbers"><div class="liq-price">${corr?'<span class="symbol">EFFR</span>':''}<strong>${number(k,v)}</strong><small>${s.unit}</small><span class="caption ${a.cached||a.stale?'':color(valueDiff)}">${delta}</span></div>
    ${a.stale||a.cached?'<p class="warning">'+(a.cached?'读取失败':'数据可能延迟')+'，仅展示历史</p>':''}
    <p class="liq-read">${observation(k,a)}</p>
    ${legend}</div>
    <div class="liq-graph"><div class="liq-window">近${s.period}${note}</div>
    <div class="liq-rank">${rank}</div>
    <div class="liq-plot"><svg tabindex="0" role="img" aria-label="${s.title}近${s.period}走势，左右方向键查阅历史报价" aria-describedby="${k}-value"></svg><div id="${k}-value" class="liq-tip" aria-live="polite" hidden></div></div></div>
    <p class="liq-plain">${s.plain}</p>
    <button class="liq-date"><span>${last[0]} · ${k==='reserves'?'周均':'美东'}</span><span>${checked.slice(5)} 检查</span></button>`
  plots.set(k,points)
  draw(k)
}

function rateHint(){
  return focusRate?'已突出 '+rates[focusRate-1][0]+'，再次点按还原':'点按上方利率，突出显示对应曲线'
}

function draw(k) {
  const pts=plots.get(k)
  if(!pts)return
  const svg=$(k).querySelector('.liq-plot svg'),tip=svg.nextElementSibling
  const w=svg.clientWidth,h=svg.clientHeight
  if(w<100)return
  const corr=k==='corridor',s=specs[k],refs=s.refs||[]
  const values=pts.flatMap(r=>r.slice(1)).concat(refs.map(r=>r[0]))
  const max=Math.max(...values),min=Math.min(...values)
  const scale=Math.max(1,Math.min(1.22,w/300))
  const step=[0.05,.1,.2,.25,.5,1,2,5,10,20,25,50,100,150,200,250,500,1000,2000,5000].find(n=>(max-min)/n<=(corr?6:5))||10000
  const low=['rrp','srf'].includes(k)?0:Math.floor((min+1e-7)/step)*step
  const high=Math.ceil((max+step*.06)/step)*step
  const right=w-7*scale,bottom=h-24*scale,left=36*scale,top=8*scale
  const x=i=>left+(right-left)*i/Math.max(1,pts.length-1)
  const y=v=>top+(high-v)*(bottom-top)/(high-low)
  const xy=(i,v)=>x(i).toFixed(1)+' '+y(v).toFixed(1)
  const text=(px,py,t,align='end',color='var(--sub)',label=false)=>`<text x="${px}" y="${py}" font-size="${(label?11.2:10.2)*scale}" fill="${color}" text-anchor="${align}" ${label?'class="guide"':''}>${t}</text>`
  let html='',labels=''
  for(let i=0;i<=Math.round((high-low)/step);i++){
    const v=+(low+step*i).toFixed(2)
    html+=`<path stroke="var(--line)" d="M${left} ${y(v)}H${right}" stroke-dasharray="3 4"/>`+text(left-7*scale,y(v)+3*scale,v)
  }
  const marks=Math.max(0,Math.min(pts.length-1,5,Math.floor((right-left)/(62*scale))-1))
  for(let i=0;i<=marks;i++){
    const j=Math.round((pts.length-1)*i/Math.max(1,marks))
    html+=text(x(j),h-4*scale,pts[j][0].slice(2),i===0?'start':i===marks?'end':'middle')
  }
  const line=(field,step=false)=>pts.map((r,i)=>i===0?'M'+xy(i,r[field]):step?'H'+x(i).toFixed(1)+'V'+y(r[field]).toFixed(1):'L'+xy(i,r[field])).join('')
  if(corr){
    let band=line(6,true)+'V'+y(pts.at(-1)[5])
    for(let i=pts.length-2;i>=0;i--)band+='V'+y(pts[i][5]).toFixed(1)+'H'+x(i).toFixed(1)
    html+=`<path d="${band}Z" fill="#178de01c"/>`
    labels+=text(left+5*scale,y(pts[0][6])+11*scale,'目标区间','start','var(--sub)',true)
  }else if(k==='spread'){
    html+=`<rect x="${left}" y="${top}" width="${right-left}" height="${y(0)-top}" fill="#aa26301b"/>`
    labels+=text(left+5*scale,top+11*scale,'正利差区 (>0)','start','var(--sub)',true)
  }else html+=`<defs><linearGradient id="${k}-fill" x1="0" y1="0" x2="0" y2="1">
    <stop stop-color="${blue}" stop-opacity=".18"/><stop offset="1" stop-color="${blue}" stop-opacity=".01"/>
    </linearGradient></defs><path d="${line(1)}L${right} ${bottom}H${left}Z" fill="url(#${k}-fill)"/>`
  const fields=corr?[1,2,3,4]:[1]
  if(corr&&focusRate)fields.push(...fields.splice(fields.indexOf(focusRate),1))
  for(const i of fields){
    const muted=corr&&focusRate&&i!==focusRate
    const stroke=rates[i-1][1],width=(corr&&focusRate===i?2:1.4)*scale
    html+=`<g opacity="${muted?.18:1}"><path d="${line(i,i>2)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round"/>
      <circle cx="${x(pts.length-1)}" cy="${y(pts.at(-1)[i])}" r="3" fill="${stroke}" stroke="var(--panel)" stroke-width="1"/></g>`
  }
  for(const [v,c,label] of refs){
    html+=`<path d="M${left} ${y(v)}H${right}" stroke="${c}" stroke-dasharray="${5*scale} ${3*scale}" stroke-width="${1.15*scale}"/>`
    labels+=text(right-5*scale,y(v)+(y(v)-top<13*scale?12:-6)*scale,label,'end',c,true)
  }
  svg.innerHTML=html+labels+'<g></g>'
  tip.hidden=true
  const cursor=svg.lastElementChild
  let timer,index
  const clear=()=>{if(cursor.isConnected){tip.hidden=true;cursor.replaceChildren()}}
  function inspect(i,touch=false){
    index=i
    const px=x(i),field=corr&&focusRate||1
    const [date,v,...rest]=pts[i]
    cursor.innerHTML=`<path d="M${px} 8V${bottom}" stroke="var(--sub)" stroke-dasharray="3 3"/><circle cx="${px}" cy="${y(pts[i][field])}" r="4" stroke="var(--panel)" stroke-width="1.5" fill="${rates[field-1][1]}"/>`
    tip.innerHTML=date+(corr?rates.map(([name,c],j)=>`<br><span style="color:${c}">${name}　${fmt(pts[i][j+1])}%</span>`).join('')+'<br>目标 '+fmt(rest[3])+'–'+fmt(rest[4])+'%':'<br>'+number(k,v)+' '+s.unit)
    tip.style.left=px>w/2?'0':'auto'
    tip.style.right=px>w/2?'auto':'0'
    tip.hidden=false
    clearTimeout(timer)
    if(touch)timer=setTimeout(clear,3500)
  }
  svg.onpointermove=svg.onpointerdown=e=>{
    const px=e.clientX-svg.getBoundingClientRect().left
    inspect(Math.max(0,Math.min(pts.length-1,Math.round((pts.length-1)*(px-left)/(right-left)))),e.pointerType!=='mouse')
  }
  svg.onkeydown=e=>{
    if(e.key==='Escape')return clear()
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
    e.preventDefault()
    const last=pts.length-1,step=e.key==='ArrowLeft'?-1:1
    inspect(e.key==='Home'?0:e.key==='End'?last:Math.max(0,Math.min(last,(index??last)+step)))
  }
  svg.onblur=clear
  svg.onpointercancel=clear
  svg.onpointerleave=e=>{if(e.pointerType==='mouse')clear()}
}
let lastBrief
function renderBrief(){
  const el=$('fundingBrief')
  const brief=fundingBrief(feed?.charts)
  const stamp=brief.date?'利率与回购 '+brief.date+' · 准备金周均 '+brief.week:''
  const extra=brief.partial?'当日回购只公布了部分场次，未纳入总结。':brief.newer?'部分指标已有新数据，等其他指标跟上再一起分析。':''
  const key=JSON.stringify(brief)
  if(key===lastBrief)return
  lastBrief=key
  const open=el.querySelector('details')?.open
  el.innerHTML=`<h3>${brief.headline}</h3>
    <p>${brief.lines[0]}</p>
    ${stamp?`<details ${open?'open':''}><summary>为什么这样判断？接下来留意什么？<i>${icon('right')}</i></summary>
    ${brief.lines.slice(1).map(line=>'<p>'+line+'</p>').join('')}</details>
    <div class="liq-sub">${stamp}${extra?'<br>'+extra:''}</div>`:''}`
}
export function updateLiquidity(data){
  feed=data
  renderBrief()
  for(const k in specs)render(k)
  $('liqErrors').textContent=data.errors?.join(' · ')||''
}
for(const k in specs)render(k)
setInterval(()=>{if(feed&&!document.hidden)renderBrief()},60000)
new ResizeObserver(()=>{for(const k of plots.keys())draw(k)}).observe($('liquidity'))
