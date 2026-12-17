import {periodName,barDate,$,fmt,clock,title,when,signalColor,zoneColor,tabs} from './ui.js'
import {zoneTitle} from './monitor.js'

const chart=$('chart'), tip=$('tip')
const gold='var(--plot-gold)', ink='var(--type)', muted='var(--sub)', panel='var(--panel)'
const tone=type=>'var(--'+(signalColor(type)||'purple')+')'
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
const text=(x,y,str,fill=muted,anchor='start',size=11,weight=400)=>
  `<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}">${str}</text>`
const line=(x,y,x2,y2,c,dash='',opacity=1)=>
  `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${c}" opacity="${opacity}" stroke-dasharray="${dash}"/>`
const rect=(x,y,w,h,r,c,opacity=1)=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" opacity="${opacity}"/>`
const dot=(x,y,r,c,opacity=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${opacity}"/>`

let mode='line', view, pinnedTime, timer, inputs
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
if($('chartModes'))tabs('chartModes','mode',value=>{
  if(value===mode)return
  mode=value
  clear()
  if(inputs)draw(...inputs)
})

function makeView(bars,levels,events,live,markers,w,h,period){
  const small=w<480, candles=mode==='candle'
  const width=w-(small?59:69),bottom=h-27
  const count=candles?clamp(Math.floor(width/7),24,130):clamp(Math.floor(width/4),64,220)
  const series=bars.slice(-count)
  const last=series.length-1
  const zones=[levels.support,levels.resistance].filter(Boolean)
  const values=series.flatMap(b=>candles?[b[2],b[3]]:[b[4]])
  for(const zone of zones)values.push(zone.hi,zone.lo)
  if(live!=null)values.push(live)
  const low=Math.min(...values), high=Math.max(...values)
  const pad=Math.max(.35,(high-low)*.12)
  const max=high+pad,min=low-pad
  const y=p=>9+(max-p)*(bottom-9)/(max-min)
  const left=candles?4:2
  const dx=(width-left-(small?10:18))/last
  const x=i=>left+dx*i
  const positions=new Map(series.map((row,i)=>[row[0],i]))
  const index=t=>positions.get(t)??-1
  const visible=markers?events.filter(e=>e.time>=series[0][0]&&e.time<=series[last][0]):[]
  return {w,h,width,bottom,small,candles,bars,series,last,period,markers,x,y,dx,index,visible,zones,min,max}
}

function axes({period,width,h,w,bottom,small,x,y,last,series,min,max}){
  const grid=[],labels=[]
  // Round the price scale independently from the observed data, never the prices.
  const raw=(max-min)/clamp(Math.round(bottom/47),3,8)
  const base=10**Math.floor(Math.log10(raw))
  const step=[1,1.5,2,2.5,3,4,5,6,8,10].find(k=>k*base>=raw)*base
  const precision=step%1===0?0:Math.abs(step*10-Math.round(step*10))<1e-6?1:2
  for(let k=Math.ceil(min/step);k*step<=max;k++){
    const price=k*step,py=Math.round(y(price))+.5
    grid.push(line(0,py,width,py,ink,'',.075))
    labels.push({py,svg:text(w-2,py+4,fmt(price,precision),muted,'end',small?10.5:11.5)})
  }
  const showDate=series[last][0]-series[0][0]>=86400000
  const intervals=Math.min(last,clamp(Math.floor(width/(showDate?105:77)),showDate?1:3,8))
  for(let k=0;k<=intervals;k++){
    const i=Math.round(last*k/intervals)
    const stamp=period==='month'||period==='day'?barDate(series[i][0],period):showDate?when(series[i][0]).replace('-','/'):clock(series[i][0],16)
    grid.push(text(x(i),h-5,stamp,muted,
      !k?'start':k===intervals?'end':'middle',small?10.5:11.5))
  }
  return {grid:grid.join(''),labels}
}

function seriesPath({series,x,y,dx,candles,bottom,small,last}){
  if(candles){
    const width=clamp(dx*.69,2,12)
    return series.map(([t,o,h,l,c],i)=>{
      const px=x(i),color=c>o?'var(--up)':c<o?'var(--down)':muted
      return line(px,y(h),px,y(l),color)+
        rect(px-width/2,Math.min(y(o),y(c)),width,Math.max(1,Math.abs(y(c)-y(o))),.6,color)
    }).join('')
  }
  const path='M'+series.map((b,i)=>x(i).toFixed(2)+' '+y(b[4]).toFixed(2)).join(' L')
  const px=x(last),py=y(series[last][4])
  return `<defs>
    <linearGradient id="priceWash" x1="0" y1="0" x2="0" y2="1">
      <stop stop-color="${gold}" stop-opacity=".22"/>
      <stop offset=".65" stop-color="${gold}" stop-opacity=".055"/>
      <stop offset="1" stop-color="${gold}" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <path d="${path} V${bottom} H${x(0)} Z" fill="url(#priceWash)"/>
  <path d="${path}" stroke="${gold}" fill="none" stroke-width="${small?1.7:1.95}" stroke-linejoin="round" stroke-linecap="round"/>`+
    dot(px,py,7.5,gold,.17)+dot(px,py,4,panel)+dot(px,py,3,gold)
}

function annotations({x,y,index,series,zones,visible,width,bottom,small,candles}){
  const bands=[],labels=[],taken=[]
  // Reserve actual price geometry, then prefer the most recent event per type.
  const points=series.map((b,i)=>[x(i),y(b[candles?2:4]),y(b[candles?3:4])])
  function label(px,py,str,color,direction,required=false){
    const r=str.length*5.5+5
    let best,cost=Infinity
    for(const d of [23,-23,39,-39,54,-54]){
      const by=py+d*direction
      if(by<10||by>bottom-10)continue
      for(const shift of [0,-20,20]){
        const bx=clamp(px+shift,r+1,width-r-3)
        if(taken.some(([a,b,w])=>Math.abs(a-bx)<w+r+4&&Math.abs(b-by)<23))continue
        const hit=points.some(([a,top,base])=>Math.abs(a-bx)<=r+3&&by>=top-11&&by<=base+11)
        if(hit&&!required)continue
        const score=Math.abs(d)+Math.abs(px-bx)+(hit?80:0)+(d<0?6:0)
        if(score<cost){cost=score;best=[bx,by,r]}
      }
    }
    if(!best)return false
    const [bx,by]=best
    taken.push(best)
    labels.push(line(px,py,bx,by,color,'',.6),
      rect(bx-r,by-9,2*r,18,5,panel,.98),rect(bx-r,by-9,2*r,18,5,color,.1),
      text(bx,by+3.8,str,color,'middle',11,550))
    return true
  }
  for(const z of zones){
    const start=Math.max(0,x(index(z.confirmed)))
    const color='var(--'+zoneColor(z)+')',old=z.broken&&!z.recovered
    bands.push(rect(start,y(z.hi),width-start,Math.max(1,y(z.lo)-y(z.hi)),0,color,old ? .055:.11),
      line(start,y(z.center),width,y(z.center),color,old?'2 4':'5 4',.75))
    label(start,y(z.center),zoneTitle(z),color,z.side==='support'?1:-1,true)
  }
  const types=new Set()
  for(const e of visible.slice().reverse()){
    const i=index(e.time),px=x(i),py=y(e.price),color=tone(e.type)
    labels.push(dot(px,py,3.7,panel),dot(px,py,2.45,color))
    if(types.has(e.type)||types.size>=(small?3:5))continue
    if(label(px,py,title[e.type],color,signalColor(e.type)==='up'?1:-1))types.add(e.type)
  }
  return {bands:bands.join(''),labels:labels.join('')}
}

function quoteGuide(live){
  const {width,w,y,last,series,small,labels}=view
  const price=live??series[last][4]
  const py=y(price)
  const guide=live==null?muted:gold
  const fill=live==null?'var(--plot-close)':gold
  const color=live==null?ink:'var(--plot-ink)'
  const value=live==null?'收 '+price.toFixed(2):fmt(price)
  $('quoteGuide').innerHTML=labels.filter(l=>Math.abs(l.py-py)>19).map(l=>l.svg).join('')+
    line(0,py,width,py,guide,'3 4',live==null ? .32:.65)+
    rect(width,py-11,w-width,22,5,fill)+text((width+w)/2,py+4,value,color,'middle',small?10.5:11.5,620)
}

export function draw(bars,levels,events,live,markers,period){
  inputs=[bars,levels,events,live,markers,period]
  const w=chart.clientWidth,h=chart.clientHeight
  if(bars.length<2||w<120||h<72){
    clear()
    view=null
    chart.replaceChildren()
    return
  }
  // A live quote is separate from the last complete close. Keep the existing
  // candle/line geometry stable for ticks inside the current chart bounds.
  const candles=mode==='candle'
  if(view && view.bars===bars && view.w===w && view.h===h && view.candles===candles &&
     view.markers===markers && (live==null||(live>=view.min&&live<=view.max))){
    quoteGuide(live)
    return
  }
  const next=makeView(bars,levels,events,live,markers,w,h,period)
  const animate=!view||view.period!==next.period||view.candles!==candles
  if(animate)clear()
  view=next
  const {grid,labels}=axes(view)
  view.labels=labels
  const marks=annotations(view)
  chart.setAttribute('aria-label',`伦敦现货黄金 ${periodName(period)} · ${candles?'蜡烛':'收盘折'}线，左右方向键查看历史价格`)
  chart.innerHTML=grid+marks.bands+`<g id="quoteGuide"></g><g id="priceHistory">${seriesPath(view)}</g>`+
    marks.labels+'<g id="cursor"></g>'
  quoteGuide(live)
  if(animate&&!reduced.matches){
    $('priceHistory').animate?.([{opacity:.25,clipPath:'inset(0 60% 0 0)'},{opacity:1,clipPath:'inset(0 -1px 0 0)'}],
      {duration:360,easing:'cubic-bezier(.18,.72,.24,1)'})
  }
  if(pinnedTime!=null)inspect(view.index(pinnedTime))
}

function inspect(i){
  if(!view)return
  const {series,x,y,w,bottom,visible,width,period}=view
  if(i<0||i>=series.length)return clear()
  const [t,o,h,l,c]=series[i],px=x(i),py=y(c)
  pinnedTime=t
  const events=visible.filter(e=>e.time===t)
  $('cursor').innerHTML=line(px,4,px,bottom,ink,'3 3',.52)+line(0,py,width,py,ink,'3 3',.52)+
    dot(px,py,8,gold,.22)+dot(px,py,4.6,panel)+dot(px,py,3.4,gold)
  const detail=`${barDate(t,period)} · ${periodName(period)}收盘`
  tip.innerHTML=`<span>${detail}</span><div>
    <span>开</span><b>${fmt(o)}</b><span>高</span><b>${fmt(h)}</b>
    <span>收</span><b class="${c>o?'up':c<o?'down':''}">${fmt(c)}</b><span>低</span><b>${fmt(l)}</b>
    </div>`+events.map(e=>`<strong style="color:${tone(e.type)}">${title[e.type]}</strong>`).join(' ')
  tip.hidden=false
  const space=w-tip.offsetWidth
  tip.style.left=clamp(px>w/2?px-tip.offsetWidth-15:px+15,0,space)+'px'
  tip.style.top=py<bottom/2?Math.max(2,bottom-tip.offsetHeight-4)+'px':'5px'
}
function clear(){
  clearTimeout(timer)
  pinnedTime=null
  tip.hidden=true
  $('cursor')?.replaceChildren()
}
chart.setAttribute('tabindex','0')
chart.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight Home End Escape')
tip.setAttribute('role','status')
chart.onkeydown=e=>{
  if(!view)return
  const i=pinnedTime==null?view.last:view.index(pinnedTime)
  if(e.key==='Escape'){
    if(!tip.hidden)e.stopPropagation()
    return clear()
  }
  const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:view.last}[e.key]
  if(next==null)return
  e.preventDefault()
  clearTimeout(timer)
  inspect(clamp(next,0,view.last))
}
chart.onpointerdown=chart.onpointermove=e=>{
  if(!view||!e.isPrimary)return
  const px=e.clientX-chart.getBoundingClientRect().left
  const i=clamp(Math.round((px-view.x(0))/view.dx),0,view.last)
  if(view.series[i][0]!==pinnedTime)inspect(i)
  clearTimeout(timer)
  if(e.pointerType!=='mouse')timer=setTimeout(clear,3500)
}
chart.onpointerleave=e=>{if(e.pointerType==='mouse')clear()}
chart.onpointercancel=chart.onblur=clear
