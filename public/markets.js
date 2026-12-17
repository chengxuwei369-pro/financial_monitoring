import {selectBond} from './bonds.js'
import {openHourly} from './hourly.js'
import {$,fmt,sign,ago,color,clock,esc,when,link,showSheet,icon,tabs} from './ui.js'
const symbols={
  dxy:['美元指数','DXY',3],usdjpy:['美元兑日元','USD/JPY',3],usdcny:['在岸人民币','USD/CNY',4],usdcnh:['离岸人民币','USD/CNH',4],
  us2y:['2 年美债','US 2Y',2],us10y:['10 年美债','US 10Y',2],real10y:['10 年实际收益率','US 10Y TIPS',2]
}
const feeds={}
const metrics={}
let policy='fed',filter='all',now=Date.now(),morePolicy=false,moreNews=false
const warnings=arr=>arr?.length?`<div class="warning">${arr.map(esc).join(' · ')}</div>`:''
const bp=m=>m.unit==='%'
function changes(m) {
  if (m.change==null) return '变化未知'
  if (bp(m)) return sign(m.change,Number.isInteger(m.change)?0:1)+' bp'
  if (m.pct!=null) return sign(m.pct)+'%'
  return sign(m.change)+' 亿美元'
}
function value(m) {return fmt(m.value,m.intraday?3:symbols[m.id]?.[2]??2)+(bp(m)?'%':'')}
function emblem(id){
  if(['us2y','us10y','real10y'].includes(id))return icon('bank')
  const flag=id==='dxy'
    ? '<path fill="#fff" d="M0 0h32v32H0z"/><path stroke="#e14a51" stroke-width="2.6" d="M0 1h32M0 6h32M0 11h32M0 16h32M0 21h32M0 26h32M0 31h32"/><path fill="#435c9d" d="M0 0h17v17H0z"/><path stroke="white" stroke-linecap="round" stroke-width="1.4" stroke-dasharray=".1 3.2" d="M4 4h11M6 7h10M4 10h11M3 13h11"/>'
    :id==='usdjpy'
    ? '<circle cx="16" cy="16" r="16" fill="#fff"/><circle cx="16" cy="16" r="7" fill="#db2143"/>'
    : '<circle cx="16" cy="16" r="16" fill="#e5463d"/><path fill="#ffdd63" d="m11 7 1.3 4h4.3l-3.5 2.5 1.4 4.1-3.5-2.5-3.5 2.5 1.4-4.1L5.4 11h4.3zM17 5h2v2h-2zm4 4h2v2h-2zm0 5h2v2h-2zm-4 4h2v2h-2z"/>'
  return '<svg aria-hidden="true" viewBox="0 0 32 32">'+flag+'</svg>'
}
function market() {
  for(const id of ['us2y','us10y']) {
    const find=feed=>feeds[feed]?.metrics?.find(m=>m.id===id)
    metrics[id]=selectBond(find('bonds'),find('treasury'),now)
  }
  const focus=document.activeElement?.closest('.instrument')?.dataset.id
  const rows=Object.entries(symbols).map(([id,[label,code]])=>{
    const m=metrics[id]
    const age=now-Date.parse(m?.time)
    const delayed=m&&(m.cached || (bp(m)&&!m.intraday?age>5*86400000:age>120000||age< -1000))
    const stamp=!m?'暂无数据':bp(m)&&!m.intraday?m.time.slice(5)+(m.fallback?' 日终备用':' 日终'):age>3600000?when(Date.parse(m.time)):clock(Date.parse(m.time))
    const mode=m&&bp(m)&&m.intraday?'盘中 ':''
    const time=esc(stamp)
    return `<button class="instrument" data-id="${id}" title="${time}${id==='dxy'?' · 查看小时图':''}">
      <i class="coin ${id}">${emblem(id)}</i>
      <span><span class="row">${label}</span><em>${code}${id==='dxy'?'<i>'+icon('out')+'</i>':''} · ${mode}${time}${delayed?'<span class="late"> · 延迟</span>':''}</em></span>
      <span class="quote"><strong>${m?value(m):'—'}</strong><b class="${color(m?.change)}">${m?changes(m):'—'}</b></span>
    </button>`
  }).join('')
  if(rows!==market.last){
    $('quotes').innerHTML=rows
    market.last=rows
    if(focus)$('quotes').querySelector('[data-id="'+focus+'"]')?.focus({preventScroll:true})
  }
  $('marketWarning').textContent=[...(feeds.bonds?.errors||[]),...(feeds.cross?.errors||[]),...(feeds.treasury?.errors||[]).filter(e=>e.includes('收益率'))].join(' · ')
}
function metricDetails(id) {
  const m=metrics[id]
  if (!m) return showSheet(symbols[id]?.[0]||'数据状态','<p>正在等待有效数据，稍后自动重试。</p>')
  const fx=m.pct!=null
  const stamp=Date.parse(m.time)
  const asof=fx||m.intraday?when(stamp).slice(0,6)+clock(stamp)+'（距今 '+ago(Math.max(now,Date.now())-stamp)+'）':m.time+'（美东观察日）'
  const explanation = fx||m.intraday?m.note:bp(m)?(m.fallback?'盘中报价未到、已延迟或休市，显示最近官方日终数据。':'')+'美国财政部收益率曲线日终值，变动相对前一报告日。1 个基点（bp）等于 0.01 个百分点。':
    id==='fedAssets'?'H.4.1 报表中的周三总资产，变化相对前一周。扩表本身无法确认量化宽松。':'财政部一般账户（TGA）日终余额，变化相对前一报告日。'
  showSheet(m.label,`<strong class="big">${value(m)}${m.unit==='亿美元'?' 亿美元':''}</strong>
    <p class="${color(m.change)}">${changes(m)}${fx?'　'+sign(m.change,symbols[id][2])+' '+esc(m.unit):''}</p>
    <p>打开时的快照 · ${asof}<br>${esc(explanation)}</p>${link(m.url,m.source)}`)
}
function story(item) {
  const news=item.category==='news'
  const time=item.time.length===10 ? item.time+(item.kind==='plan'?' 起':'') : when(Date.parse(item.time))
  const tint=item.kind==='geo'?'geo':item.category==='treasury'?'treasury':item.kind==='gold'?'gold':''
  const stamp=news?`<b>${time.slice(6)}</b><span>${time.slice(0,5)}</span>`:esc(time)
  return `<a class="story" href="${esc(item.url)}" rel="noopener noreferrer" target="_blank">
    <time datetime="${esc(item.time)}">${stamp}</time>
    <div class="story-meta"><span class="story-topic ${tint}">${esc(item.tag)}</span>${esc(item.source)}<i>${icon('out')}</i></div>
    <h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p></a>`
}

// A clock refresh shouldn't interrupt keyboard focus or replay the entrance.
const rendered=new WeakMap()
function renderFeed(root,html,action){
  if(rendered.get(root)===html)return
  rendered.set(root,html)
  const focus=root.contains(document.activeElement)
  const prior=document.activeElement?.closest('.story')?.href
  root.innerHTML=html
  if(focus){
    const target=prior?[...root.querySelectorAll('.story')].find(a=>a.href===prior):root.querySelector('.more')
    target?.focus({preventScroll:true})
  }
  if(!action)return
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  if(action==='collapse'&&root.getBoundingClientRect().top<0){
    root.closest('section').scrollIntoView({behavior:reduced?'instant':'smooth'})
  }
  if(reduced)return
  const nodes=action==='expand'?[...root.querySelectorAll('.story')].slice(5,10):[root]
  nodes.forEach((el,i)=>el.animate([{opacity:.25,transform:'translateY(7px)'},{opacity:1,transform:'translateY(0)'}],
    {duration:270,delay:i*28,fill:'backwards',easing:'cubic-bezier(.2,.8,.2,1)'}))
}
function stories(items,open,kind){
  const label=kind==='news'?'资讯':'政策动态'
  return `<div class="stories">${items.slice(0,open?undefined:5).map(story).join('')}</div>`+
    (items.length>5?`<button class="more" aria-expanded="${open}">${open?'收起':'查看全部 '+items.length+' 条'+label}<i>${icon('right')}</i></button>`:'')
}
function policyList(action) {
  const data=feeds[policy]
  $('policyTime').textContent=data?'检查于 '+clock(data.checked):'正在查询官方来源'
  const root=$('policyContent')
  if(!data){renderFeed(root,'<p class="explain">等待官方数据…</p>',action);return}
  const m=metrics[policy==='fed'?'fedAssets':'tga']
  const block=m?`<button class="metric" data-id="${esc(m.id)}"><span>${esc(m.label)}</span><time>${esc(m.time)}</time>
    <strong>${value(m)} <small>亿美元</small></strong>
    <span>${policy==='fed'?'较上周':'较上日'} <span class="${color(m.change)}">${changes(m)}</span></span><i>${icon('right')}</i></button>`:''
  const order=['statement','plan','minutes','balance','purchase']
  const list=policy==='fed'?data.items.slice().sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)):data.items
  renderFeed(root,block+warnings(data.errors)+(list.length?stories(list,morePolicy,'policy'):'<p class="explain">暂时没有可显示的官方公告。</p>'),action)
}
function newsList(action) {
  const data=feeds.news
  $('newsTime').textContent=data?'检查于 '+clock(data.checked):'正在查询新闻源'
  if(!data){renderFeed($('newsContent'),'<p class="explain">等待最新报道…</p>',action);return}
  const list=data.items.filter(e=>(filter==='all'||filter===e.kind)&&now-Date.parse(e.time)<=86400000)
  renderFeed($('newsContent'),warnings(data.errors)+(list.length?stories(list,moreNews,'news'):'<p class="explain">最近抓取的报道里暂无符合条件的资讯。</p>')+
    '<p class="explain footnote">近 24 小时的公开报道，每分钟检查。标题来自媒体，关注点仅供对照。</p>',action)
}
tabs('newsTabs','value',v=>{filter=v;moreNews=false;newsList('switch')})
tabs('policyTabs','value',v=>{policy=v;morePolicy=false;policyList('switch')})
policyList()
newsList()
$('marketInfo').onclick=()=>showSheet('关联市场与日涨跌',`
  <h3>美元指数与汇率</h3><p>每 30 秒检查一次，点美元指数查看小时图，点其他行查看报价时间和来源。汇率按美元兑当地货币显示，红色代表数值上涨，绿色代表数值下跌。</p>
  <h3>美国国债收益率</h3><p>2 年和 10 年名义收益率每 30 秒检查一次。盘中数据无效时改用美国财政部的日终值。10 年实际收益率按日更新。1 bp 是 0.01 个百分点。</p>
  <h3>最近一次数据时间</h3><dl>${Object.entries(symbols).map(([id,[name]])=>{
    const m=metrics[id]
    return '<dt>'+name+'</dt><dd>'+(m?bp(m)&&!m.intraday?esc(m.time):when(Date.parse(m.time)):'—')+'</dd>'
  }).join('')}</dl><p>盘中为北京时间，日终为美东报告日。不同市场的交易时段和日涨跌基准可能不同。</p>`)
$('quotes').onclick=e=>{const el=e.target.closest('button');if(el?.dataset.id==='dxy')openHourly('dxy');else if(el)metricDetails(el.dataset.id)}
$('policyContent').onclick=e=>{
  const el=e.target.closest('button')
  if(!el)return
  if(el.dataset.id) metricDetails(el.dataset.id)
  else {morePolicy=!morePolicy;policyList(morePolicy?'expand':'collapse')}
}
$('newsContent').onclick=e=>{if(e.target.closest('.more')){moreNews=!moreNews;newsList(moreNews?'expand':'collapse')}}
export function updateMarket(name,data,t) {
  now=t
  feeds[name]={items:[],...data}
  const ids={cross:['dxy','usdjpy','usdcny','usdcnh'],treasury:['tga','us2y','us10y','real10y'],fed:['fedAssets']}
  for(const id of ids[name]||[])delete metrics[id]
  for(const m of data.metrics||[])metrics[m.id]=m
  if(name==='news')newsList()
  if(name===policy)policyList()
  if(name==='cross'||name==='bonds'||name==='treasury')market()
}
export function refreshTime(t) {
  now=t
  market()
  newsList()
}
market()
