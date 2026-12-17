import {$,color,esc,ago,fmt,clock,when,link,showSheet,tabs} from './ui.js'
import {hourlyAverages,hourlyCurrent,hourlyState,periods} from './averages.js'
const colors=['var(--type)','var(--chart-gold)','var(--aqua)','var(--purple)']
const feeds={}, prices={}
let selected='xauHour',now=0,view,timer,cursor
const svg=$('hourSvg'),tip=$('hourTip')
const digits=()=>selected==='dxy'?3:2
const number=n=>fmt(n,digits())
const name=()=>selected==='dxy'?'DXY':'XAU/USD'
const lineName=i=>i?'EMA'+periods[i-1]:'收盘'
const text=(x,y,str,anchor='start')=>`<text x="${x}" y="${y}" fill="var(--sub)" font-size="11" text-anchor="${anchor}">${str}</text>`

function plot() {
  const width=svg.clientWidth,height=svg.clientHeight
  const rows=feeds[selected]?.rows||[]
  const shown=rows.slice(width<480?-80:-144)
  view=null
  clear()
  svg.replaceChildren()
  if(shown.length<2)return
  const all=shown.flatMap(r=>r.slice(1).filter(Number.isFinite))
  const lo=Math.min(...all),hi=Math.max(...all)
  const margin=Math.max((hi-lo)*.08,0.001)
  const range=hi-lo+margin*2
  const end=width-57, base=height-23
  const x=i=>2+(end-4)*i/(shown.length-1)
  const y=p=>8+(hi+margin-p)/range*(base-16)
  const paths=[]
  for (let i=0;i<5;i++){
    const p=lo-margin+range*i/4,py=y(p)
    paths.push(`<path d="M0 ${py}H${end}" stroke="var(--line)" stroke-dasharray="3 4"/>`,text(width,py+4,number(p),'end'))
  }
  const count=width<420?2:3
  for(let i=0;i<=count;i++){
    const j=Math.round(i*(shown.length-1)/count)
    const label=when(shown[j][0]).slice(0,8).replace('-','/')+'时'
    paths.push(text(x(j),height-2,label,i===0?'start':i===count?'end':'middle'))
  }
  for(const i of [0,3,2,1]){
    let d=''
    const key=i+1
    shown.forEach((row,j)=>{
      if(row[key]!=null)d+=(d?'L':'M')+x(j).toFixed(1)+' '+y(row[key]).toFixed(1)
    })
    if(!d)continue
    paths.push(`<path data-line="${lineName(i)}" stroke="${colors[i]}" stroke-width="${i?1.8:1.55}" fill="none" stroke-linejoin="round" d="${d}"/>`)
  }
  view={x,y,shown,end,base}
  svg.innerHTML=paths.join('')+'<g id="hourCursor"></g>'
}

// Leave the text selection and accessibility tree alone for unchanged values.
const previous=new Map()
function write(id,html){
  if(previous.get(id)===html)return
  $(id).innerHTML=html
  previous.set(id,html)
}
function quoteLine() {
  const q=prices[selected]
  const fresh=q&&!q.cached&&now-q.ts<= (selected==='dxy'?120000:5000) && now-q.ts>=-1000
  const amount=fresh?number(q.value):'—'
  const label=q?(fresh?(selected==='dxy'?esc(q.source)+' · ':'')+clock(q.ts):'报价延迟'):'等待报价'
  write('hourPrice',`<span class="symbol">${name()}</span><strong class="${fresh?color(q.change):''}">${amount}</strong> <small>${label}</small>`)
  const data=feeds[selected]
  if(!data){
    write('hourSummary','')
    write('hourLegend','')
    return
  }
  const {rows}=data,last=rows.at(-1)
  const expired=!!data.cached || !hourlyCurrent(rows,now)
  write('hourSummary',`<p>${hourlyState(rows,now,expired)}</p>
    <small class="${expired?'late':''}">${last?when(last[0])+' 收盘 · '+number(last[1]):'等待完整小时线'}</small>`)
  write('hourLegend',periods.map((n,i)=>{
    const avg=last?.[i+2]
    const diff=q?.value-avg
    const where=expired||!fresh||avg==null?'':Math.abs(diff)<0.5*10**(-digits())?'相近':diff>0?'现价在上':'现价在下'
    return `<div><span style="color:${colors[i+1]}">━ EMA${n}</span><strong>${number(avg)}</strong><small>${where}</small></div>`
  }).join(''))
}
function render() {
  const data=feeds[selected]
  const ready=(data?.rows.length||0)>1
  const loading=$('hourLoading')
  loading.hidden=ready
  loading.textContent=data?'缺少完整小时数据，稍后自动重试':'正在读取 '+name()+' 小时线…'
  $('hourFoot').innerHTML=data?
    `<span>${esc(data.source||'数据源暂不可用')} · ${data.rows.length} 根</span><button id="hourInfo">时间与算法 ›</button>${data.errors?.length?'<p class="warning">'+esc(data.errors.join(' · '))+'</p>':''}`:''
  quoteLine()
  plot()
}

export function updateHourly(k,data,time){
  now=time
  feeds[k]={...data,rows:hourlyAverages(data.points||[],now)}
  if(k===selected)render()
}
export function hourlyQuote(k,q,time){
  now=time
  prices[k]=q
  quoteLine()
}
export function openHourly(k){
  $('hourTabs').querySelector('[data-value="'+k+'"]').click()
  $('hourly').scrollIntoView({block:'start',behavior:'instant'})
}
tabs('hourTabs','value',value=>{selected=value;render()})
$('hourFoot').onclick=e=>{
  if(!e.target.closest('#hourInfo'))return
  const data=feeds[selected]
  const t=data.rows.at(-1)?.[0]
  showSheet(name()+' · 1 小时趋势',`<h3>${esc(data.source)}</h3><p>${esc(data.note)}<br>最近检查于 ${when(data.checked)}。${t?'上次收盘在 '+when(t)+'，距今 '+ago(now-t)+'。':''}</p>
    ${data.url?link(data.url,'小时行情来源'):''} ${selected==='dxy'&&prices.dxy?.url?link(prices.dxy.url,'指数报价'):''}
    <h3>怎么看这四条线</h3><p>主线是每小时收盘价，黄、绿、紫线分别是 20、50 和 200 小时指数移动平均。越短的线对最近的价格越敏感。手指沿图滑动可核对任一收盘点。</p>
    <p>每条线先取完整窗口的简单平均，之后以 2 ÷（周期 + 1）加权更新。用全部 ${data.rows.length} 根收盘值计算，仅展示最近一段。横轴按交易小时排列，休市时段不补点。三线最大间距小于收盘的 0.1% 时显示为靠近。</p>
    <p>本图的趋势描述仅使用已收盘的小时数据。上方最新价来自${selected==='dxy'?esc(prices.dxy?.source||'关联市场'):'顶部现货源'}，与历史源可能有价差。报价或小时线已过期时暂停相对位置比较。</p>`)
}
function clear(){
  clearTimeout(timer)
  cursor=null
  tip.hidden=true
  $('hourCursor')?.replaceChildren()
}
function inspect(index){
  clearTimeout(timer)
  const {x,y,shown,end,base}=view
  const i=cursor=Math.min(shown.length-1,Math.max(0,index))
  const px=x(i)
  const [time,...values]=shown[i]
  $('hourCursor').innerHTML=`<path d="M${x(i)} 0V${base}" stroke="var(--sub)" stroke-dasharray="3 3"/>`+values.map((v,j)=>v==null?'':`<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${colors[j]}"/>`).join('')
  tip.hidden=false
  tip.style.left=px>end/2?'0':'auto'
  tip.style.right=px>end/2?'auto':'0'
  tip.innerHTML=when(time)+values.map((v,j)=>`<br><span style="color:${colors[j]}">${lineName(j)}　${number(v)}</span>`).join('')
}
svg.setAttribute('tabindex','0')
svg.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End Escape')
tip.setAttribute('role','status')
svg.onkeydown=e=>{
  if(!view)return
  if(e.key==='Escape')return clear()
  const end=view.shown.length-1
  const i=cursor??end
  const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:end}[e.key]
  if(next==null)return
  e.preventDefault()
  inspect(next)
}
svg.onpointerdown=svg.onpointermove=e=>{
  if(!view||!e.isPrimary)return
  const px=e.clientX-svg.getBoundingClientRect().left
  inspect(Math.round((px-2)/(view.x(1)-2)))
  if(e.pointerType!=='mouse')timer=setTimeout(clear,3500)
}
svg.onblur=clear
svg.onpointerleave=e=>{if(e.pointerType==='mouse')clear()}
svg.onpointercancel=clear
new ResizeObserver(plot).observe($('hourPlot'))
render()
