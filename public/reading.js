import {periodName,barDate,$,fmt,color,signalColor,zoneColor,clock,when,title,esc,showSheet,icon} from './ui.js'
import {barsFor,zones,levelState,zoneTitle,historyIsCurrent} from './monitor.js'
import {analyze} from './technical.js'
import {openHourly} from './hourly.js'
import {draw} from './chart.js'

let minutes='5',bars=[],levels={},analysis={},markers=true
let last, live, quotedAt, delayed, failed, loaded, origin="现货数据", feedTime
const sides=['support','resistance']
const longer=()=>['60','day','month'].includes(minutes)
const dateLabel=t=>barDate(t,minutes)
const hm=t=>longer()?dateLabel(t):clock(t,16)
const span=()=>minutes==='month'?'3 个月':minutes==='day'?'3 个交易日':minutes==='60'?'3 个交易小时':minutes*3+' 分钟'
const pair=z=>fmt(z.lo)+' – '+fmt(z.hi)
const lastEvent = (...kinds)=>analysis.events.findLast(e=>kinds.includes(e.type))
const names={support:'支撑',resistance:'阻力'}
const recent=e=>e && e.time>=bars[Math.max(0,bars.length-3)][0]
const info={
  golden:'短期动能转强',death:'短期动能转弱',bearish:'价格创新高，涨势却变弱了',bullish:'价格创新低，跌势却放缓了',
  overbought:'最近涨得较快',oversold:'最近跌得较快'
}

export function setMinutes(m) {minutes=m}
export function toggleMarkers() {
  markers=!markers
  $('toggle').setAttribute('aria-pressed',String(markers))
  redraw()
}
function redraw() {draw(bars,levels,analysis.events||[],live,markers,minutes)}
new ResizeObserver(redraw).observe($('plot'))

export function prepare(history,time) {
  loaded=!!history
  origin=history?.source||'现货数据'
  feedTime=history?.active??history?.points?.at(-1)?.[0]
  failed=history?.cached || history && !history.points?.length
  const key=minutes==='month'?'months':minutes==='60'?'bars':'points'
  bars=longer()?(history?.[key]||[]).filter(b=>b[0]<=time):barsFor(history?.points||[],Number(minutes),time)
  last=bars.at(-1)
  levels=zones(bars)
  // Long periods use trading-bar order across nights, weekends and variable months.
  if(longer()){
    analysis=analyze(bars.map((b,i)=>[i,b[4]]),1,time)
    for(const event of analysis.events)event.time=bars[event.time][0]
  }else analysis=analyze(bars.map(b=>[b[0],b[4]]),minutes*60000,time)
}

function trend() {
  const {ema20,ema50}=analysis
  if (ema50==null) return ['数据还不够，暂时看不出方向',`${hm(last[0])} 收在 ${fmt(last[4])} 美元。还差 ${50-bars.length} 根连续收盘才能比较长短趋势。`]
  const p=last[4]
  const direction=ema20>ema50 && p>ema20?'上行':ema20<ema50 && p<ema20?'下行':'来回波动'
  const first=bars.at(-7)[4],middle=bars.at(-4)[4]
  const a=middle-first,b=p-middle
  let tone=b>0?'刚刚走高':b<0?'刚刚走低':'近 '+span()+'持平'
  if (a*b>0) {
    const change=Math.abs(b)<Math.abs(a)?'变慢了':Math.abs(b)>Math.abs(a)?'加快了':'差不多'
    tone=(b>0?'短线涨势':'短线跌势')+change
  } else if (a*b<0) tone=b>0?'短线回升':'短线回落'
  const motion=v=>v===0?'持平':`<span class="${color(v)}">${v>0?'涨 ':'跌 '}${fmt(Math.abs(v))}</span>`
  const heading=(direction==='来回波动'?'金价来回波动':'整体'+direction)+'，'+tone
  const body=`${hm(last[0])} 收在 ${fmt(p)} 美元。前 ${span()}${motion(a)}，随后 ${span()}${motion(b)}。`
  return [heading,body]
}

function summary() {
  const [headline,body]=trend()
  const cross=lastEvent('golden','death'),div=lastEvent('bearish','bullish')
  const r=analysis.rsi
  const state=r==null?'强弱待确认':r>=70?'涨得较快 · 超买':r<=30?'跌得较快 · 超卖':'未超买或超卖'
  const labels=[recent(cross)?hm(cross.time)+' '+title[cross.type]:analysis.signal==null?'交叉待确认':'近 3 根无交叉',state,
    recent(div)?hm(div.time)+' '+title[div.type]:bars.length<23?'背离待确认':'近 3 根无背离']
  const tones=delayed?[]:[recent(cross)?signalColor(cross.type):'','',recent(div)?signalColor(div.type):'']
  return `<h3>${delayed?'上次收盘 · ':''}${headline}</h3>
    <p>${delayed?'数据延迟或休市。':''}${body}</p>
    <div class="meta">${labels.map((s,i)=>`<span class="tag ${tones[i]||''}">${s}</span>`).join('')}</div>`
}

function levelCard(side) {
  const z=levels[side],low=side==='support'
  const name=zoneTitle(z,side)
  const badge=`<span class="${delayed?'':zoneColor(z)}">${name}</span>`
  if (!z) return `${badge}<p>还没有确认的${low?'低点':'高点'}</p>`
  const {state,distance}=levelState(z,delayed?null:live,levels.atr)
  const action=low?'跌破':'突破'
  let test
  if (delayed) test='历史区间 · '+hm(z.confirmed)+' 确认'
  else if (state.startsWith('盘中')) test=state+'，等收盘确认'
  else if (z.recovered) test=hm(z.recovered)+(low?' 收盘已站回':' 收盘已回落')
  else if (z.broken) test=hm(z.broken)+' 收盘'+action+(state.includes('盘中')?(low?'，现已回升':'，现已回落'):'')
  else test=state+' · '+hm(z.pivot)+(low?' 止跌':' 遇阻')
  const distanceLabel=distance==null?'暂无距离':distance===0?'在区间内':'相距 '+fmt(distance)+' 美元'
  return `
    <span class="row">${badge}<span class="caption">${distanceLabel}</span></span>
    <strong>${z.lo.toFixed(2)}–${z.hi.toFixed(2)}</strong><p>${test}</p>`
}
function currentPeriod(time){
  if(minutes==='60')return time-last[0]<3600000
  if(!longer())return historyIsCurrent(feedTime,last[0],Number(minutes),time)
  // Source labels are UTC trading dates. Only compare against the next
  // confirmed period when the feed has reached the current day or month.
  if(!feedTime)return false
  const today=new Date(time)
  if(minutes==='day')return new Date(feedTime).toISOString().slice(0,10)===today.toISOString().slice(0,10)
  const previous=Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),0)
  return dateLabel(feedTime)===today.toISOString().slice(0,7)&&dateLabel(last[0])===dateLabel(previous)
}
export function renderTechnical(price,time,stamp) {
  live=price
  quotedAt=stamp
  delayed=failed||!last||!currentPeriod(time)
  if (delayed) live=null
  $('chartMsg').hidden=bars.length>=2
  $('chartMsg').textContent=!loaded?'正在读取已收盘行情…':failed?'历史行情读取失败，自动重试中':'该周期收盘数据不足，试试更短周期'
  $('reviewTime').textContent=periodName(minutes)+(last?' · '+hm(last[0])+' 收盘':'')
  const behind=last?Math.floor((time-last[0])/60000):0
  $('historyTime').textContent=origin+' · '+(last?(delayed?dateLabel(last[0]):hm(last[0]))+' 收盘'+(failed?' · 读取失败':delayed?' · 延迟':!longer()&&behind>0?' · '+behind+' 分钟前':''):'等候收盘')
  $('historyTime').className=last&&delayed||failed?'late':''
  $('historyTime').nextElementSibling.hidden=live==null
  $('reading').innerHTML=last?summary():loaded?'收盘数据不足，暂时看不出方向。':'正在核对收盘数据…'
  if(!last) $('levels').replaceChildren()
  else for (const side of sides) {
    let button=$('levels').querySelector('[data-side="'+side+'"]')
    if (!button) {
      button=document.createElement('button')
      button.className='level'
      button.dataset.side=side
      $('levels').append(button)
    }
    button.innerHTML=levelCard(side)
  }
  redraw()
}

function levelExplanation(side) {
  const z=levels[side],low=side==='support'
  if(!z) return `<p>${names[side]}还没有足够的已确认拐点。</p>`
  const {state,distance}=levelState(z,delayed?null:live,levels.atr)
  let html=`<h3>${zoneTitle(z)} · ${pair(z)}</h3>
    <p>${dateLabel(z.pivot)} 的${low?'最低':'最高'}价为 ${fmt(z.center)}，两侧各有两根线可对照。${hm(z.confirmed)} 确认，以当时常见波幅的四分之一（${fmt(z.width)} 美元）向两边展开。</p>
    <p>${state}。${distance==null?'收盘线或报价延迟，暂停盘中比较。':'盘中价格与该区间相距 '+fmt(distance)+' 美元。'}${z.broken?hm(z.broken)+' 收盘'+(low?'跌破下沿':'突破上沿')+'。':''}${z.recovered?hm(z.recovered)+' 收盘'+(low?'重新站到上沿之上':'回到下沿之下')+'。':''}</p>`
  if(z.previous)html+=`<p>前一次${low?'跌破':'突破'}发生在 ${dateLabel(z.previous.broken)}，原区间为 ${pair(z.previous)}。</p>`
  return html
}

function openSignals(side) {
  if(!last) return showSheet('技术观察','<p>没有足够的已收盘数据，稍后再试。</p>')
  const {ema20,ema50,rsi,macd,signal,events,error}=analysis
  const summary=`<p>打开时的快照 · ${live!=null?'盘中报价 '+fmt(live)+' 美元（'+clock(quotedAt)+'）':'暂无盘中比较'}<br>此处不随报价刷新，返回看板查看最新距离。</p><p>${esc(origin)} XAU/USD · ${periodName(minutes)}<br>截至 ${dateLabel(last[0])}，共 ${bars.length} 根已收盘。${longer()?'按交易周期排列，休市不补值。'+(minutes==='month'?'月线按同源日线汇总。':''):'1 分钟线更新至 '+when(feedTime)+'。'}${delayed?'数据延迟或休市，以下均为历史记录。':''}</p>`
  const explain=`<h3>怎样判断区间</h3><p>支撑是价格曾止跌的地方，阻力是曾遇阻的地方。用最近 80 根里的局部低点或高点，等右侧两根收完再确认。相邻高低点较近时，两个区域可能重叠。</p>
    <p>近 14 根的常见波幅（ATR）为 ${fmt(levels.atr)} 美元。离区间不超过半个波幅算接近。盘中越界只作观察。只有收盘越过外沿才确认，原区间至少保留之后 12 根，直至新拐点替换或观察期结束。收盘跨回整个区间才算站回或回落。</p>`
  if (side) return showSheet(names[side]+'区间',summary+levelExplanation(side)+explain)
  const lastCross=lastEvent('golden','death')
  const div=lastEvent('bullish','bearish')
  const eventText=e=>e?dateLabel(e.time)+' '+title[e.type]+'。'+e.reason:'暂无已确认信号。'
  showSheet('技术信号与依据',summary+`
    ${error?'<p class="warning">'+esc(error)+'</p>':''}
    <p><span class="up">红色表示上涨或偏强</span>，<span class="down">绿色表示下跌或偏弱</span>。超买和超卖用紫色标记，单凭这两个信号无法判断反转。</p>
    <h3>趋势 · 短期和长期均价</h3>
    <p>最近的收盘价是 ${fmt(last[4])}。短期均价（EMA20）为 ${fmt(ema20)}，长期均价（EMA50）为 ${fmt(ema50)}。收盘价、短期均价、长期均价依次降低时，标为上行。反过来标为下行，其余为来回波动。涨跌快慢比较相邻两段各 3 根的收盘价变化。</p>
    <h3>动能 · MACD（12、26、9）</h3>
    <p>快线上穿信号线叫金叉，下穿叫死叉。${lastCross?'最近一次 · ':''}${eventText(lastCross)}<br>最新快线 ${fmt(macd)}，信号线 ${fmt(signal)}。</p>
    <h3>强弱 · RSI（14）</h3>
    <p>收盘值 ${fmt(rsi)}。${rsi==null?'样本不足。':rsi>=70?'处于超买区。':rsi<=30?'处于超卖区。':'处在中间区域。'}达到 70 为超买，降至 30 为超卖，只说明近期涨跌较集中。</p>
    <h3>顶背离和底背离</h3>
    <p>价创新高但强弱指标没跟上，叫顶背离。价创新低但指标反而抬升，叫底背离。要等价格和指标在同一根线转向，并由左右各两根收盘确认。</p>
    <p>最近一次 · ${eventText(div)}</p>
    <details open><summary>最近的确认记录（北京时间）</summary>
    ${events.slice(-15).reverse().map(e=>`<div class="story"><span class="tag ${signalColor(e.type)}">${title[e.type]}</span>　${dateLabel(e.time)} · ${fmt(e.price)}<p>${info[e.type]}。${esc(e.reason)}</p></div>`).join('')||'<p>暂无记录</p>'}</details>
    ${sides.map(levelExplanation).join('')}${explain}`)
}
$('levels').onclick=e=>{const b=e.target.closest('button');if(b)openSignals(b.dataset.side)}
$('signals').onclick=()=>openSignals()
$('toggle').onclick=toggleMarkers
$('openHour').onclick=()=>{
  if(document.body.classList.contains('full'))expand(false)
  openHourly('xauHour')
  $('hourTabs').querySelector('.selected').focus({preventScroll:true})
}
function expand(animate=true) {
  const panel=document.querySelector('.hero')
  const before=panel.getBoundingClientRect()
  const full=document.body.classList.toggle('full')
  for(const area of document.querySelectorAll('header,#gold,.content>:not(.overview),.overview>:not(.hero)'))area.inert=full
  $('expand').setAttribute('aria-expanded',String(full))
  for(const animation of panel.getAnimations())animation.cancel()
  if(animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const after=panel.getBoundingClientRect()
    const from=`translate(${before.x-after.x}px,${before.y-after.y}px) scale(${before.width/after.width},${before.height/after.height})`
    panel.animate([{transform:from,transformOrigin:'0 0'},{transform:'none',transformOrigin:'0 0'}],
      {duration:345,easing:'cubic-bezier(.2,.8,.2,1)'})
  }
  $('expand').innerHTML='<i>'+icon(full?'shrink':'expand')+'</i>'
  $('expand').setAttribute('aria-label',full?'退出放大':'放大图表')
}
$('expand').onclick=()=>expand()
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('sheet').open&&document.body.classList.contains('full'))expand()})

