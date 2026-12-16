import {selectBond} from './bonds.mjs'
import {openHourly} from './hourly.mjs'
import {$,fmt,sign,ago,color,clock,esc,when,link,showSheet,icon,tabs} from './ui.mjs'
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
function market() {
  for(const id of ['us2y','us10y']) {
    const find=feed=>feeds[feed]?.metrics?.find(m=>m.id===id)
    metrics[id]=selectBond(find('bonds'),find('treasury'),now)
  }
  $('quotes').innerHTML=Object.entries(symbols).map(([id,[label,code]])=>{
    const m=metrics[id]
    const age=now-Date.parse(m?.time)
    const delayed=m&&(m.cached || (bp(m)&&!m.intraday?age>5*86400000:age>120000||age< -1000))
    const stamp=!m?'暂无数据':bp(m)&&!m.intraday?m.time.slice(5)+(m.fallback?' 日终备用':' 日终'):age>3600000?when(Date.parse(m.time)):clock(Date.parse(m.time))
    return `<button class="instrument" data-id="${id}">
      <span class="row">${label}</span><em>${code}${id==='dxy'?'<span style="color:var(--gold)"> · 小时图 ↗</span>':''}</em>
      <strong>${m?value(m):'—'}</strong><b class="${color(m?.change)}">${m?changes(m):'—'}</b>
      <small>${m?.intraday?'盘中 · ':''}${stamp}${delayed?'<span class="late"> · 延迟</span>':''}</small>
    </button>`
  }).join('')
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
    <p>${asof}<br>${esc(explanation)}</p>${link(m.url,m.source)}`)
}
function story(item) {
  const time=item.time.length===10 ? item.time+(item.kind==='plan'?' 起':'') : when(Date.parse(item.time))
  const tint=item.kind==='geo'?'geo':item.category==='treasury'?'blue':''
  return `<a class="story" href="${esc(item.url)}" rel="noopener noreferrer" target="_blank">
    <div class="meta"><span class="tag ${tint}">${esc(item.tag)}</span>${esc(item.source)}<time>${time}</time><i>${icon('out')}</i></div>
    <h3>${esc(item.title)}</h3><p>${esc(item.summary)}</p></a>`
}
function policyList() {
  const data=feeds[policy]
  $('policyTime').textContent=data?'检查于 '+clock(data.checked):'正在查询官方来源'
  const root=$('policyContent')
  if(!data){root.innerHTML='<p class="explain">等待官方数据…</p>';return}
  const m=metrics[policy==='fed'?'fedAssets':'tga']
  const block=m?`<button class="metric" data-id="${m.id}"><span>${m.label}</span><strong>${value(m)} 亿美元</strong>
    <span class="meta">${m.time} · ${policy==='fed'?'较上周':'较上日'} <span class="${color(m.change)}">${changes(m)}</span><i>${icon('right')}</i></span></button>`:''
  const order=['statement','plan','minutes','balance','purchase']
  const list=policy==='fed'?data.items.slice().sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind)):data.items
  root.innerHTML=block+warnings(data.errors)+list.slice(0,morePolicy?undefined:5).map(story).join('')+
    (list.length>5?`<button class="more">${morePolicy?'收起':'查看全部 '+list.length+' 条政策动态'}</button>`:'')
}
function newsList() {
  const data=feeds.news
  $('newsTime').textContent=data?'检查于 '+clock(data.checked):'正在查询新闻源'
  if(!data) return
  const list=data.items.filter(e=>(filter==='all'||filter===e.kind)&&now-Date.parse(e.time)<=86400000)
  $('newsContent').innerHTML=warnings(data.errors)+(list.length?list.slice(0,moreNews?undefined:5).map(story).join(''):'<p class="explain">最近抓取的报道里暂无符合条件的资讯。</p>')+
    (list.length>5?`<button class="more">${moreNews?'收起':'查看全部 '+list.length+' 条资讯'}</button>`:'')+
    '<p class="explain footnote">选自近 24 小时的公开报道，每分钟检查。标题来自媒体，关注点仅供对照。</p>'
}
tabs('newsTabs','value',v=>{filter=v;moreNews=false;newsList()})
tabs('policyTabs','value',v=>{policy=v;morePolicy=false;policyList()})
$('quotes').onclick=e=>{const el=e.target.closest('button');if(el?.dataset.id==='dxy')openHourly('dxy');else if(el)metricDetails(el.dataset.id)}
$('policyContent').onclick=e=>{
  const el=e.target.closest('button')
  if(!el)return
  if(el.dataset.id) metricDetails(el.dataset.id)
  else {morePolicy=!morePolicy;policyList()}
}
$('newsContent').onclick=e=>{if(e.target.closest('.more')){moreNews=!moreNews;newsList()}}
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
