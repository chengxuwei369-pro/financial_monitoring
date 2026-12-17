import {$,icon} from './ui.js'

const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const dialog=$('finder'), input=$('query'), list=$('results')
function jump(id){
  if(location.hash!=='#'+id)location.hash=id
  else $(id).scrollIntoView()
}
const destinations=[
  ['伦敦现货黄金','XAU/USD','ingot','gold','金价 现货金 黄金 price'],
  ['支撑与阻力','盘面解读','pulse','review','压力位 支撑位 趋势'],
  ['技术信号与依据','MACD · RSI','signals',()=>$('signals').click(),'金叉 死叉 顶背离 底背离 超买 超卖'],
  ['关联市场','美元与美债','bars','markets','外汇 汇率'],
  ['美元指数','DXY · 1 小时','hour',()=>$('quotes').querySelector('[data-id=dxy]').click(),'ema 小时趋势'],
  ['伦敦金小时趋势','EMA 20 / 50 / 200','chart',()=>$('openHour').click(),'xauusd 均线'],
  ['美元流动性','资金面','water','liquidity','流动性总览'],
  ['美联储与 QE','政策追踪','bank',()=>{$('policyTabs').firstElementChild.click();jump('policy')},'FOMC 购债 扩表'],
  ['美国财政部','政策追踪','bank',()=>{$('policyTabs').lastElementChild.click();jump('policy')},'TGA 发债'],
  ['重要资讯','新闻','news','news','中东 地缘 宏观 快讯'],
  ['利率走廊','EFFR · SOFR','water','corridor','IORB 隔夜利率'],
  ['隔夜利差','SOFR − IORB','water','spread','利差'],
  ['隔夜逆回购','ON RRP','water','rrp','缓冲池'],
  ['常备回购便利','SRF','water','srf','使用量'],
  ['银行准备金','WRESBAL','water','reserves','准备金余额'],
  ['报价与数据时效','行情来源','info',()=>$('sources').click(),'延迟 价格 时间'],
  ...Array.from(document.querySelectorAll('.instrument:not([data-id=dxy])'),el=>{
    const {id}=el.dataset
    return [el.querySelector('.row').textContent,el.querySelector('em').textContent.split(' · ')[0],'bars',()=>$('quotes').querySelector('[data-id='+id+']').click(),id+' '+(id.startsWith('usd')?'外汇 汇率':'美债 收益率 国债')]
  })
]
let rows=[],cursor=0
const clean=text=>text.toLowerCase().replace(/[\s/·]/g,'')
function filter(){
  const q=clean(input.value)
  rows=destinations.filter(([name,detail,,,hint])=>clean(name+detail+hint).includes(q))
  list.innerHTML=rows.map(([name,detail,glyph],i)=>`<button data-i="${i}"><i>${icon(glyph)}</i>${name}<small>${detail}</small></button>`).join('') || '<p>没找到匹配的市场或功能</p>'
  list.scrollTop=0
  choose(0)
}
function choose(i){
  list.children[cursor]?.classList.remove('chosen')
  cursor=i
  if(rows.length)list.children[i]?.classList.add('chosen')
}
function run(i){
  if(!rows[i])return
  dialog.close()
  const action=rows[i][3]
  if(typeof action==='string')jump(action)
  else action()
}
$('search').onclick=()=>{
  input.value=''
  filter()
  dialog.showModal()
  input.focus()
}
$('dismiss').onclick=()=>dialog.close()
dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
list.onpointermove=e=>{const b=e.target.closest('button');if(b)choose(+b.dataset.i)}
list.onclick=e=>{const b=e.target.closest('button');if(b)run(+b.dataset.i)}
input.oninput=filter
input.onkeydown=e=>{
  if(e.isComposing)return
  if(e.key==='Enter'){e.preventDefault();run(cursor)}
  if(!rows.length||!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  choose((cursor+rows.length+(e.key==='ArrowDown'?1:-1))%rows.length)
  list.children[cursor].scrollIntoView({block:'nearest',behavior:'instant'})
}
document.addEventListener('keydown',e=>{
  if(e.isComposing||document.querySelector('dialog[open]')||document.body.classList.contains('full'))return
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'||e.key==='/'){
    e.preventDefault()
    $('search').click()
  }
})

// Only introduce panels below the fold once. A tick never restarts a transition.
const reveal=new IntersectionObserver(entries=>{
  for(const {target,isIntersecting} of entries){
    if(!isIntersecting)continue
    reveal.unobserve(target)
    if(reduced.matches||target.getBoundingClientRect().top<innerHeight*.45)continue
    target.animate([{opacity:.52,translate:'0 14px'},{opacity:1,translate:'0 0'}],
      {duration:460,easing:'cubic-bezier(.18,.76,.25,1)'})
  }
})
document.querySelectorAll('.panel:not(.hero)').forEach(panel=>reveal.observe(panel))
$('hourTabs').addEventListener('click',e=>{
  if(reduced.matches||!e.target.closest('button'))return
  $('hourPlot').animate([{opacity:.4,translate:'5px 0'},{opacity:1,translate:'0 0'}],{duration:280,easing:'ease-out'})
})
