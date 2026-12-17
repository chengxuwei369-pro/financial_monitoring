import {updateLiquidity} from './liquidity.js'
import {updateHourly,hourlyQuote} from './hourly.js'
import {$,esc,fmt,sign,color,clock,when,ago,icon,tabs,link,showSheet} from './ui.js'
import {setMinutes,prepare,renderTechnical} from './reading.js'
import {updateMarket,refreshTime} from './markets.js'
import {ageStatus} from './monitor.js'
import './motion.js'
import {Latency} from './latency.js'

document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon))
$('close').onclick=()=>$('sheet').close()
$('sheet').onclick=e=>{if(e.target===$('sheet') && e.clientY<$('sheet').getBoundingClientRect().top)$('sheet').close()}

let offset=0, source='',stream=false, history, quote, fault='', es, pulse=0, sync=0, phase='waiting'
const now=()=>Date.now()+offset
const status=document.querySelector('.live')
const latency=new Latency()
function active() {
  if (document.hidden || !es || (!rolling && es.readyState!==1) || fault) return 'offline'
  if (!sync) return 'waiting'
  return ageStatus(quote,now())
}
function redraw() {
  const time=now()
  const fresh=active()==='fresh'
  $('price').textContent=fresh?fmt(quote.price):'—'
  if(!fresh||!quote?.browser) delete $('price').dataset.timing
  const ref=history?.close
  const compare=fresh && ref && !history.cached && Math.abs(quote.ts-ref.ts)<3600000 && !history.errors?.some(e=>e.includes('昨收'))
  const change=compare ? quote.price-ref.value:null
  $('miniPrice').textContent=document.querySelector('.full-price').textContent=$('price').textContent
  $('miniChange').textContent=compare?sign(change*100/ref.value)+'%':fresh?'XAU/USD':'伦敦金'
  $('miniChange').className=compare?color(change):''
  $('change').className=compare?color(change):''
  $('change').innerHTML=compare?`${change?'<i>'+icon('arrow')+'</i>':''}${sign(change)}　${sign(change*100/ref.value)}%`:'—'
  $('basis').textContent=compare?'较昨收 '+fmt(ref.value):fresh?'等待参考昨收':quote?'上次报价 '+fmt(quote.price)+' 美元':'等待新报价'
  $('sourceLabel').textContent=source?`${quote?.fallback?'金十异常 · ':''}${source} · ${stream?'推流':'2 秒轮询'} · ${quote?(time-quote.ts>3600000?when(quote.ts):clock(quote.ts))+' 报价':'同步中'}`:'国际参考行情 · 等待连接'
  renderTechnical(fresh?quote.price:null,time,quote?.ts)
  hourlyQuote('xauHour',fresh?{value:quote.price,ts:quote.ts,change}:null,time)
}
function updateAge(force=false) {
  const time='北京时间 '+clock(now())
  if($('spanTime').textContent!==time)$('spanTime').textContent=time
  const state=active()
  const age=quote?ago(now()-quote.ts):''
  const syncing=!sync && !fault
  const labels={waiting:'正在同步',fresh:age+'前',stale:'过期 '+age,clock:'时钟异常',offline:syncing?'正在同步':'已断流'}
  const statusText={waiting:'同步报价中',fresh:stream?'推流已连接':'监控中',stale:'报价延迟或休市',clock:'请检查时钟',offline:syncing?'重新同步中':'数据连接中断'}
  $('age').className='age '+(state==='offline'&&!syncing?'stale':state)
  $('age').textContent=$('miniAge').textContent=$('fullAge').textContent=labels[state]
  $('status').textContent=statusText[state]
  status.className='live '+(state==='fresh'?'connected':state==='waiting'||syncing?'':'offline')
  $('gold').classList.toggle('dim',state!=='fresh')
  if (state!==phase||force) redraw()
  phase=state
}
function latencyPanel() {
  const {count,cadence,toFrame,paintWait,skew}=latency.summary()
  if (count<2) return '<p>收到两次新报价后，可重新点开查看本次更新间隔。</p>'
  const seconds=t=>(t/1000).toFixed(2)+' 秒'
  return `<h3>本次观测 · 最近 ${count} 笔</h3>
    <dl class="latency">
      <dt>报价到达间隔中位数</dt><dd>${seconds(cadence.median)}</dd>
      <dt>最长到达间隔</dt><dd>${seconds(cadence.max)}</dd>
      <dt>源报价至绘制前中位数</dt><dd>${fmt(toFrame.median,0)} 毫秒</dd>
      <dt>源报价至绘制前 P95</dt><dd>${fmt(toFrame.p95,0)} 毫秒</dd>
      <dt>浏览器收到至绘制前中位数</dt><dd>${fmt(paintWait.median,0)} 毫秒</dd>
    </dl>
    <p>约 95% 的样本用时不超过 P95。只统计当前连接已显示的报价。源时间及设备时钟可能有偏差。${skew?'本次检测到时间先后不一致，跨设备耗时仅供参考。':''}</p>`
}
function showTiming() {
  const q=quote
  const isWall=source==='华尔街见闻'
  const isJin=source==='金十 MCP'
  const ts=t=>t?when(t).slice(0,5)+' '+clock(t,23):'—'
  const timing=q?`<dl><dt>源报价</dt><dd>${ts(q.ts)}</dd><dt>行情服务收到</dt><dd>${ts(q.received)}</dd>
    <dt>浏览器收到</dt><dd>${ts(q.browser)}</dd><dt>页面绘制前</dt><dd>${ts(q.frame)}</dd></dl>`:''
  showSheet('报价与数据时效',`<h3>${source||'XAU/USD'} · ${stream?'WebSocket 推流':'约 2 秒轮询'}</h3>
    <p>${fault?esc(fault)+'。':''}伦敦现货黄金的国际参考价，单位为美元/金衡盎司。${stream?'使用行情商提供的现货参考价字段，源时间精确到秒。':isWall?'华尔街见闻 XAUUSD.OTC 现货快照。':isJin?'金十授权现货快照。轮询可能跳过部分报价。':'取瑞讯 AT 标准档买卖报价的中间值。两次请求之间的波动可能被跳过。'}超过 5 秒视为过期，停止盘中比较。</p>
    ${timing}<p>以上为打开此面板时的快照。时间按行情服务时钟估计，绘制前指浏览器下一帧回调，不含屏幕显示耗时。${q?.bid?'该笔买价 '+fmt(q.bid)+'，卖价 '+fmt(q.ask)+'。':''}</p>
    ${link(stream?'https://twelvedata.com/docs/websocket/websocket-getting-started':isWall?'https://wallstreetcn.com/markets':isJin?'https://mcp.jin10.com/app/doc.html':'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',source+' 行情来源')}
    ${latencyPanel()}
    <h3>走势和参考昨收</h3>
    <p>分钟图来自${esc(history?.source)} 的 XAU/USD 参考价，每 30 秒读取，仅采用已完成的分钟线。5 和 15 分钟线由完整分钟线汇总。小时线每 3 分钟读取，日线每 10 分钟读取，月线按自然月汇总同源日线。日线与月线显示源交易日期，仅纳入已结束的周期。折线连接收盘价，蜡烛图显示开盘、最高、最低和收盘价。金色虚线是独立的盘中报价，不参与指标计算。不同来源可能存在价差。</p>
    <p>涨跌为盘中价对该历史源参考昨收的差额。${history?.close?'参考昨收 '+fmt(history.close.value)+'，源报价时间 '+when(history.close.ts)+'。':''}${esc(history?.errors?.join(' · '))}</p>
    ${link(history?.url,(history?.source||'')+' XAU/USD 分钟线')}
    <h3>涨跌颜色</h3>
    <p><span class="up">红色表示上涨或偏强</span>，<span class="down">绿色表示下跌或偏弱</span>。各项变动按这个指标自身的方向着色。美元、美债或流动性指标上涨，不代表金价也会上涨。</p>
    <h3>关联市场与动态</h3>
    <p>美元指数、汇率和华尔街见闻的 2 年、10 年美债名义收益率每 30 秒读取，实际源时间可能更早。美债盘中报价失效时回退到美国财政部日终值，10 年实际收益率采用财政部日终值。美联储、纽约联储与财政部页面每 3 分钟检查，个别公告正文可缓存 15 分钟。资讯每分钟检查，来源为新浪财经、金十数据和中新网，关键词筛选可能遗漏或误判。</p>
    <p>行情在页面打开时刷新。流动性数据每天北京时间 07:00 自动检查，浏览时每 15 分钟再检查。锁屏或切到后台可能暂停，返回后等待新报价。页面时间均为北京时间，官方报告日期保留当地口径。</p>`)
}
for(const id of ['age','sources','timing'])$(id).onclick=showTiming
let period='5'
const series={}
function refreshChart(){
  const data=period==='60'?series.xauHour:['day','month'].includes(period)?series.xauDay:history
  prepare(data,now())
  redraw()
}
tabs('periods','minutes',value=>{period=value;setMinutes(value);refreshChart()})

let generation=0,rolling=false
async function calibrate(g) {
  const start=Date.now()
  try {
    const t=await (await fetch('/api/time',{cache:'no-store',signal:AbortSignal.timeout(3000)})).json()
    const end=Date.now()
    const drift=Math.round(t-(start+end)/2)
    if(g===generation && end-start<1000) offset=Math.abs(drift)<25?0:drift
  } catch {}
}
function stop() {
  rolling=false
  generation++
  latency.reset()
  es?.close()
  es=null
  pulse=0
  sync=0
  quote=null
  hourlyQuote('dxy',null,now())
  fault=''
  updateAge(true)
}
function connect() {
  stop()
  if(document.hidden)return
  const g=generation
  pulse=Date.now()
  const client=es=new EventSource('/api/events')
  function listen(name,callback){
    client.addEventListener(name,e=>{
      if(g!==generation || document.hidden)return
      pulse=Date.now()
      callback(JSON.parse(e.data))
    })
  }
  listen('complete',()=>{rolling=true})
  listen('init',data=>{
    if(data.cloud && rolling){
      rolling=false
      calibrate(g)
      return
    }
    latency.reset()
    source=data.source
    stream=data.stream
    fault=''
    quote=null
    sync=0
    offset=data.cloud?0:data.time-Date.now()
    if(Math.abs(offset)<25)offset=0
    calibrate(g)
    // A cached last price is a historical observation only, never a fresh tick.
    if(data.last && ageStatus(data.last,now())==='stale') {quote=data.last;source=quote.source;sync=1}
    updateAge(true)
  })
  listen('stale',q=>{
    if(ageStatus(q,now())!=='stale')return
    quote=q
    source=q.source
    sync=1
    fault=''
    updateAge(true)
  })
  listen('quote',q=>{
    if(quote && q.ts<quote.ts)return
    source=q.source
    quote={...q,browser:now()}
    sync=1
    fault=''
    updateAge(true)
    const sample=quote
    requestAnimationFrame(()=>{
      if (sample!==quote || active()!=='fresh')return
      sample.frame=now()
      latency.add(sample)
      // Public UI timings also allow repeatable local latency checks.
      $('price').dataset.timing=JSON.stringify([sample.ts,sample.received,sample.browser,sample.frame])
    })
  })
  listen('liquidity',updateLiquidity)
  listen('history',data=>{history=data;refreshChart()})
  for (const name of ['fed','cross','bonds','treasury','news']) listen(name,data=>{
    updateMarket(name,data,now())
    if(name==='cross'){
      const m=data.metrics?.find(m=>m.id==='dxy')
      hourlyQuote('dxy',m&&{...m,ts:Date.parse(m.time)},now())
    }
  })
  for(const name of ['xauHour','xauDay','dxy'])listen(name,data=>{
    if(name!=='xauDay')updateHourly(name,data,now())
    if(name==='dxy')return
    series[name]=data
    if(period==='60'&&name==='xauHour'||['day','month'].includes(period)&&name==='xauDay')refreshChart()
  })
  listen('pulse',()=>updateAge())
  listen('fault',reason=>{fault=reason;updateAge(true)})
  client.onerror=()=>{
    if (generation!==g)return
    if(rolling && client.readyState===0){updateAge();return}
    fault='与行情服务的连接中断，正在重连'
    hourlyQuote('dxy',null,now())
    sync=0
    updateAge(true)
  }
}
let lastCheck=Date.now()
setInterval(()=>{
  if(document.hidden)return
  const t=Date.now()
  // EdgeOne aggregates several public sources; allow a cold request to finish
  // before treating the EventSource as disconnected.
  if (navigator.onLine && (t-lastCheck>5000 || t<lastCheck || pulse && t-pulse>30000)) connect()
  lastCheck=t
  updateAge()
},250)
setInterval(()=>{if(!document.hidden){calibrate(generation);refreshTime(now());redraw()}},30000)
document.addEventListener('visibilitychange',()=>{lastCheck=Date.now();document.hidden?stop():connect()})
addEventListener('pagehide',stop)
addEventListener('pageshow',e=>{if(e.persisted)connect()})
addEventListener('online',connect)
addEventListener('offline',()=>{stop();fault='网络已断开';updateAge(true)})
const links=[...document.querySelectorAll('nav a')]
const header=document.querySelector('header')
const priceRow=document.querySelector('.price-row')
const navBar=document.querySelector('nav')
let selectedLink
function nav(){
  let current=links.filter(a=>document.querySelector(a.hash).getBoundingClientRect().top<innerHeight*.32).at(-1)||links[0]
  if (scrollY+innerHeight>=document.documentElement.scrollHeight-4)current=links.at(-1)
  if (innerWidth>980 && current.hash==='#markets' && location.hash!=='#markets')current=links[0]
  if (innerWidth>980 && current.hash==='#news' && location.hash!=='#news')current=links.find(a=>a.hash==='#policy')
  if (scrollY<50)current=links[0]
  header.classList.toggle('compact',priceRow.getBoundingClientRect().bottom<header.offsetHeight)
  if(current===selectedLink)return
  selectedLink=current
  links.forEach(a=>{
    a.classList.toggle('active',a===current)
    if(a===current)a.setAttribute('aria-current','location')
    else a.removeAttribute('aria-current')
  })
  alignNav()
}
function alignNav(){
  if(!selectedLink)return
  navBar.style.setProperty('--offset',selectedLink.offsetLeft+'px')
  navBar.style.setProperty('--size',selectedLink.offsetWidth+'px')
}
new ResizeObserver(alignNav).observe(navBar)
addEventListener('scroll',nav,{passive:true})
addEventListener('hashchange',nav)
addEventListener('resize',()=>{nav();alignNav()})
document.fonts.ready.then(nav)
connect()
nav()
import('./horizon.js')

// When opening a shared section link, the preceding charts can grow as their
// histories arrive. Keep the anchor aligned only until the user takes over.
const entry=links.find(a=>a.hash===location.hash && a.hash!=='#gold')
if(entry) {
  const target=document.querySelector(entry.hash)
  const controls=new AbortController()
  const align=new ResizeObserver(()=>target.scrollIntoView({block:'start',behavior:'instant'}))
  const end=()=>{controls.abort();align.disconnect()}
  for(const key of ['pointerdown','touchstart','wheel','keydown','hashchange','pagehide'])
    addEventListener(key,end,{signal:controls.signal,passive:true})
  for(const block of document.querySelectorAll('#gold,.overview,.overview>*,.content>section')){
    if(block===target)break
    if(block.contains(target))continue
    align.observe(block)
  }
  setTimeout(end,18000)
}
