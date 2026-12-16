import {$,fmt,clock,title,when,esc,signalColor,zoneColor} from './ui.mjs'
import {zoneTitle} from './monitor.mjs'

const chart=$('chart'), tip=$('tip')
let hover=null, timer, lastDraw
const gold='var(--chart-gold)', green='var(--down)', red='var(--up)'
const tone=type=>({up:red,down:green})[signalColor(type)]||'var(--purple)'
const text=(x,y,str,fill='var(--sub)',anchor='start',size=11,weight=400)=>
  `<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}">${str}</text>`
const line=(x,y,x2,y2,c,dash='',opacity=1)=>`<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${c}" opacity="${opacity}" stroke-dasharray="${dash}"/>`
const rect=(x,y,w,h,r,c,opacity=1)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" opacity="${opacity}"/>`
const dot=(x,y,r,c,opacity=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${opacity}"/>`

export function draw(bars,levels,events,live,markers) {
  const w=chart.clientWidth,h=chart.clientHeight
  const small=w<480
  const series=bars.slice(small?-80:-110)
  if (series.length<2) {
    chart.replaceChildren()
    lastDraw=null
    tip.hidden=true
    return
  }
  const width=w-58,bottom=h-24,right=width-8
  const points=series.map(b=>b[4])
  const zones=[levels.support,levels.resistance].filter(Boolean)
  const span=points.concat(zones.flatMap(z=>[z.lo,z.hi]))
  if (live!=null) span.push(live)
  const low=Math.min(...span),high=Math.max(...span)
  const padding=Math.max((high-low)*.16,.35)
  const max=high+padding,min=low-padding
  const y=price=>8+(max-price)*(bottom-14)/(max-min)
  const x=i=>2+i*(right-2)/(series.length-1)
  const last=series.length-1
  const index=time=>Math.round((time-series[0][0])/(series[1][0]-series[0][0]))
  lastDraw={series,x,y,width,events}
  const strokes=[`<defs><linearGradient id="fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${gold}" stop-opacity=".24"/><stop offset="1" stop-color="${gold}" stop-opacity=".005"/></linearGradient></defs>`]
  const labels=[],dots=[],used=[]
  const visible=markers?events.filter(e=>e.time>=series[0][0] && e.time<=series[last][0]):[]
  const anchors=visible.map(e=>[x(index(e.time)),y(e.price)])
  anchors.push([right,y(points[last])])
  // Labels share a single layout pass, with priority for the two price zones.
  function place(px,py,dir,half,required=false){
    let best=null,score=Infinity
    for (const dy of [22*dir,-22*dir,36*dir,-36*dir]) {
      const ty=py+dy
      if(ty<11||ty>bottom-9)continue
      for (const dx of [0,-20,20,-40,40]){
        const tx=Math.max(half+1,Math.min(width-half-2,px+dx))
        if (used.some(([a,b,r])=>Math.abs(tx-a)<half+r+3 && Math.abs(ty-b)<23)) continue
        const hit=anchors.some(([a,b])=>Math.abs(tx-a)<half+6 && Math.abs(ty-b)<16)
        if(hit && !required) continue
        const cost=Math.abs(tx-px)+Math.abs(dy)+(hit?100:0)+(dy*dir<0?3:0)
        if(cost<score){score=cost;best=[tx,ty,half]}
      }
    }
    if(best)used.push(best)
    return best
  }
  for(let i=0;i<=4;i++){
    const value=min+(max-min)*i/4,py=y(value)
    strokes.push(line(0,py,width,py,'var(--type)','3 4',.105))
    if (live==null || Math.abs(py-y(live))>17) labels.push(text(w-1,py+4,fmt(value,1),'var(--sub)','end'))
    const j=Math.round(i*last/4)
    labels.push(text(x(j),h-4,clock(series[j][0],16),'var(--sub)',i===0?'start':i===4?'end':'middle',small?10.5:11))
  }
  const path='M'+points.map((p,i)=>x(i).toFixed(2)+' '+y(p).toFixed(2)).join(' L')
  strokes.push(`<path d="${path} V${bottom} H2 Z" fill="url(#fill)"/>`)
  for (const z of zones) {
    const low=z.side==='support',c=zoneColor(z)==='up'?red:green
    const start=Math.max(0,x(index(z.confirmed)))
    const old=z.broken&&!z.recovered
    strokes.push(rect(start,y(z.hi),width-start,Math.max(2,y(z.lo)-y(z.hi)),1,c,old ? .07 : .14),
      line(start,y(z.center),width,y(z.center),c,old?'2 4':'5 3',old ? .6 : .9))
    const spot=place(start+4,y(z.center),low?1:-1,old?20:15,true)
    if(spot){
      const [tx,ty,r]=spot
      strokes.push(line(start,y(z.center),tx,ty,c,'2 2',.8))
      labels.push(rect(tx-r,ty-9,r*2,18,4,'var(--panel)',.96),text(tx,ty+4,zoneTitle(z),c,'middle',11))
    }
  }
  strokes.push(`<path d="${path}" fill="none" stroke="${gold}" stroke-width="${small?1.9:2.15}" stroke-linejoin="round" stroke-linecap="round"/>`,
    dot(right,y(points[last]),8,gold,.16),dot(right,y(points[last]),3.6,gold))
  if (live!=null) {
    const py=y(live)
    strokes.push(line(0,py,width,py,gold,'3 4',.55))
    labels.push(rect(width,py-10,58,20,4,gold),text(width+29,py+4,fmt(live),'var(--flag-text)','middle',11,650))
  }
  if(markers) {
    const types=new Set()
    for (const e of visible.reverse()) {
      const i=index(e.time)
      if (i<0 || i>last) continue
      const px=x(i),py=y(e.price),c=tone(e.type)
      dots.push(dot(px,py,4.6,'var(--panel)'),dot(px,py,3.1,c))
      if(types.has(e.type) || types.size>=(small?4:6)) continue
      const dir=py<38?1:py>bottom-36?-1:c===red?1:-1
      const spot=place(px,py,dir,20)
      if(!spot)continue
      const [tx,ty]=spot
      strokes.push(line(px,py,tx,ty,c,'',.85))
      labels.push(rect(tx-20,ty-10,40,20,5,c===green?'var(--down-fill)':c===red?'var(--up-fill)':'var(--purple-fill)'),text(tx,ty+4,title[e.type],c,'middle',11,550))
      types.add(e.type)
    }
  }
  chart.innerHTML=strokes.join('')+dots.join('')+labels.join('')+'<g id="cursor"></g>'
  if (hover!=null) inspect(hover)
}

function inspect(px) {
  if (!lastDraw) return
  const {series,x,y,width,events}=lastDraw
  const i=Math.min(series.length-1,Math.max(0,Math.round((px-2)/(x(1)-x(0)))))
  const [t,o,h,l,c]=series[i]
  const signals=events.filter(e=>e.time===t)
  $('cursor').innerHTML=line(x(i),0,x(i),chart.clientHeight-22,'var(--type)','3 3',.6)+dot(x(i),y(c),5,'var(--type)')+dot(x(i),y(c),3,gold)
  tip.innerHTML=`${when(t)} 收盘<br>开 ${fmt(o)}　收 ${fmt(c)}<br>高 ${fmt(h)}　低 ${fmt(l)}`+signals.map(e=>`<br><b style="color:${tone(e.type)}">${esc(title[e.type])}</b>`).join('')
  tip.hidden=false
  tip.style.left=px>width/2?'0':'auto'
  tip.style.right=px>width/2?'auto':'0'
}
function clear(){
  hover=null
  tip.hidden=true
  $('cursor')?.replaceChildren()
}
chart.onpointerdown=chart.onpointermove=e=>{
  hover=e.clientX-chart.getBoundingClientRect().left
  inspect(hover)
  clearTimeout(timer)
  timer=setTimeout(clear,3500)
}
chart.onpointerleave=e=>{if(e.pointerType==='mouse')clear()}
chart.onpointercancel=clear
