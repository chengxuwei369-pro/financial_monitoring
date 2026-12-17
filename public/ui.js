export const $ = id=>document.getElementById(id)
export const esc = s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const fmt = (n, digits=2) => Number.isFinite(n) ? n.toLocaleString('en-US',{minimumFractionDigits:digits,maximumFractionDigits:digits}) : '—'
export const sign = (n, digits=2) => Number.isFinite(n) ? (n>0?'+':n<0?'−':'') + fmt(Math.abs(n),digits) : '—'
export const color = n=>n>0?'up':n<0?'down':''
export const signalColor=type=>['golden','bullish'].includes(type)?'up':['death','bearish'].includes(type)?'down':''
export const zoneColor=z=>!z?'':(z.side==='support')!==Boolean(z.broken&&!z.recovered)?'up':'down'
const stamp = t=>new Date(+t + 28800000).toISOString()
export const clock = (t, end=19)=> t ? stamp(t).slice(11,end) : '—'
export const when = t=> t ? stamp(t).slice(5,16).replace('T',' ') : '—'
export const periodName=p=>p==='month'?'月线':p==='day'?'日线':p==='60'?'1 小时线':p+' 分钟线'
export const barDate=(t,p)=>p==='month'?stamp(t).slice(0,7):p==='day'?stamp(t).slice(0,10):when(t)
export const ago = ms => ms< -1000?'时钟异常':ms<60000?Math.max(0,ms/1000).toFixed(1)+' 秒':ms<3600000?Math.floor(ms/60000)+' 分钟':Math.floor(ms/3600000)+' 小时'
export const title = {golden:'金叉',death:'死叉',bearish:'顶背离',bullish:'底背离',overbought:'超买',oversold:'超卖'}
const paths={
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
 pause:'M8.5 5v14m7-14v14',
 play:'M7 4v16l12-8z',
 line:'M2 17l6-7 5 4 9-10M2 21h20',
 candles:'M7 2v4m0 10v5m-3-5h6V6H4zM17 2v7m0 8v5m-3-5h6V9h-6z',
 signals:'M3 6h5m4 0h9M3 18h10m4 0h4M10 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4ZM15 16a2 2 0 1 0 0 4 2 2 0 1 0 0-4Z',
 ingot:'M9 4h6l2 6H7l2-6ZM4 13h6l2 6H2l2-6Zm10 0h6l2 6H12l2-6Z',
 arrow:'M4 12h15m-6-6 6 6-6 6',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
 moon:'M20.8 14A9.2 9.2 0 0 1 10 3.2 9.1 9.1 0 1 0 20.8 14Z',
 water:'M2 6q2.5-3 5 0t5 0 5 0 5 0M2 12q2.5-3 5 0t5 0 5 0 5 0M2 18q2.5-3 5 0t5 0 5 0 5 0',
 hour:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 6v6l4 2',
 chart:'M3 3v18h18M6 15l5-6 4 3 6-8',
 bank:'M2 9h20L12 3 2 9ZM3 21h18M5 18v-6m5 6v-6m4 6v-6m5 6v-6',
 bars:'M4 19V9h3v10H4Zm6.5 0V4h3v15h-3Zm6.5 0v-7h3v7h-3Z',
 news:'M5 20V4h16v14a2 2 0 0 1-2 2H5a3 3 0 0 1-3-3V9m7-1h8m-8 4h8m-8 4h5',
 info:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Zm-10 4v-5m0-4v.3',
 right:'m9 6 6 6-6 6',
 expand:'M8 3H3v5m13-5h5v5m0 8v5h-5M3 16v5h5',
 shrink:'M3 8h5V3m13 5h-5V3m0 18v-5h5M8 21v-5H3',
 close:'M5 5l14 14M19 5 5 19',
 pin:'m14 3 7 7-3 1-5 5-1 4-8-8 4-1 5-5 1-3ZM8 16l-6 6',
 pulse:'M2 12h5l3-9 4 18 3-9h5',
 out:'M6 18 18 6M7 6h11v11'
}
export const icon = name=>`<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`
export const link = (url,description='查看原文')=>/^https:\/\//.test(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(description)} ↗</a>`:''
export function showSheet(label,html) {
  $('sheetTitle').textContent=label
  $('sheetBody').innerHTML=html
  if (!$('sheet').open) $('sheet').showModal()
  $('sheet').scrollTop=0
}
export function tabs(id,name,choose) {
  const group=$(id)
  const update=button=>{
    for (const b of group.children) {
      b.classList.toggle('selected',b===button)
      b.setAttribute('aria-pressed',String(b===button))
    }
  }
  update(group.querySelector('.selected'))
  group.onclick=e=>{
    const b=e.target.closest('button')
    if (b) {update(b);choose(b.dataset[name])}
  }
}
