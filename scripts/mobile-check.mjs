// Optional live integration test. Runs against the local server during market
// hours, with Chrome and playwright-core. Does not require an API key.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
const {chromium} = createRequire(import.meta.url)('playwright-core')
const browser = await chromium.launch({channel:'chrome',headless:true})
const errors = []
try {
  const page = await browser.newPage({
    viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true
  })
  const client = page.context()
  page.on('pageerror',e=>errors.push(e.message))
  // Withhold only the quote events in this test tab to reproduce a stalled
  // upstream even when the local heartbeat and other feeds are healthy.
  await page.addInitScript(()=>{
    window.EventSource = class extends EventSource {
      addEventListener(name,listener,options) {
        super.addEventListener(name,event=>{
          if (!window.holdPrices || name!=='quote') listener(event)
        },options)
      }
    }
  })
  await page.goto('http://127.0.0.1:' + (Number(process.env.PORT)||8787) + '/')
  const read = selector=>page.innerText(selector)
  const tap = selector=>page.locator(selector).first().tap({timeout:5000})
  const stamp = async ()=>{
    await page.waitForSelector('#price[data-timing]')
    return JSON.parse(await page.getAttribute('#price','data-timing'))[0]
  }
  await stamp()
  const palette=()=>page.locator('html').getAttribute('data-theme')
  assert.equal(await palette(),'dark')
  await tap('#theme')
  await page.reload()
  assert.equal(await palette(),'light')
  await stamp()
  await page.waitForSelector('#levels strong')
  for (const mode of ['light','dark']) {
    assert.equal(await palette(),mode)
    const marks=await page.locator('.up,.down').evaluateAll(nodes=>nodes.map(el=>{
      const [r,g]=getComputedStyle(el).color.match(/\d+/g).map(Number)
      return el.classList.contains('up')?r>g:g>r
    }))
    assert.ok(marks.length && marks.every(Boolean))
    if(mode==='light') {
      await tap('#theme')
      await page.waitForSelector('html[data-theme=dark]')
    }
  }
  assert.ok(await page.locator('#dunes img').evaluateAll(imgs=>imgs.length===3&&imgs.every(img=>img.naturalWidth>0)))
  await tap('#motion')
  await page.waitForSelector('#dunes.still')
  await tap('#motion')
  await page.waitForSelector('#dunes:not(.still)')
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.waitForSelector('#motion',{state:'hidden'})
  await page.waitForSelector('#dunes.still')
  await page.emulateMedia({reducedMotion:'no-preference'})
  for (const width of [320,360,375,430,600,601,768,981,1024,1161,1440,390]) {
    await page.setViewportSize({width,height:844})
    await page.waitForTimeout(150)
    const overflow = await page.evaluate(()=>[document.documentElement,
      ...document.querySelectorAll('button, section, nav, .level strong, .line, .panel')
    ].filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.tagName+' '+el.className))
    assert.deepEqual(overflow,[],'页面宽度 '+width+' 溢出 '+overflow.join(', '))
  }
  for(const [value,name] of [['60','1 小时线'],['day','日线'],['month','月线']]){
    await tap('[data-minutes="'+value+'"]')
    await page.waitForSelector('#priceHistory')
    assert.ok((await read('#reviewTime')).startsWith(name))
    await tap('[data-mode=candle]')
    await page.focus('#chart')
    await page.keyboard.press('End')
    assert.ok((await read('#tip')).includes(name+'收盘'))
    await tap('[data-mode=line]')
  }
  for (const minutes of [1,15,5]) {
    await tap('[data-minutes="'+minutes+'"]')
    assert.match(await read('#reviewTime'),new RegExp('^'+minutes+' 分钟线'))
    await page.waitForSelector('#chart path')
  }
  await tap('[data-mode="candle"]')
  assert.match(await page.getAttribute('#chart','aria-label'),/蜡烛/)
  await tap('#chart')
  assert.match(await read('#tip'),/收盘/)
  await page.keyboard.press('Home')
  const first=await read('#tip')
  await page.keyboard.press('End')
  assert.notEqual(first,await read('#tip'))
  await page.keyboard.press('Escape')
  await tap('#expand')
  await page.waitForSelector('.full .full-price')
  assert.equal(await read('.full-price'),await read('#price'))
  assert.equal(await page.locator('header').evaluate(el=>el.inert),true)
  await page.focus('#chart')
  await page.keyboard.press('End')
  await page.waitForSelector('#tip:visible')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.full #tip',{state:'hidden'})
  assert.equal(await page.locator('body.full').count(),1)
  await tap('#expand')
  await tap('[data-mode="line"]')
  assert.match(await page.getAttribute('#chart','aria-label'),/折线/)
  await tap('#search')
  await page.locator('#query').fill('不存在的板块')
  assert.match(await read('#results'),/没找到/)
  await page.locator('#query').fill('美债')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForSelector('#sheet[open]')
  assert.match(await read('#sheetTitle'),/美债/)
  await tap('#close')
  await page.keyboard.press('Control+k')
  await page.locator('#query').fill('DXY')
  await page.keyboard.press('Enter')
  await page.waitForSelector('header.compact .ticker')
  assert.equal(await read('#miniPrice'),await read('#price'))
  assert.match(await read('#hourPrice'),/DXY/)
  await tap('.ticker')
  await page.waitForSelector('header:not(.compact) .brand')
  await tap('#signals')
  assert.match(await read('#sheetBody'),/顶背离和底背离/)
  assert.match(await read('#sheetBody'),/打开时的快照/)
  await tap('#close')
  await tap('nav a[href="#hourly"]')
  const legends = new Map()
  for (const k of ['xauHour','dxy','xauHour']) {
    await tap('#hourTabs [data-value="'+k+'"]')
    await page.waitForSelector('#hourSvg [data-line="EMA200"]')
    assert.equal(await page.locator('#hourSvg path[data-line]').count(),4)
    assert.match(await read('#hourPrice'),k==='dxy'?/DXY/:/XAU\/USD/)
    await page.focus('#hourSvg')
    await page.keyboard.press('Home')
    await page.waitForSelector('#hourTip:visible')
    const left=await read('#hourTip')
    await page.keyboard.press('End')
    assert.notEqual(await read('#hourTip'),left)
    await page.keyboard.press('Escape')
    legends.set(k,await read('#hourLegend'))
  }
  assert.notEqual(legends.get('xauHour'),legends.get('dxy'))
  await page.waitForSelector('#policyContent .story')
  await tap('[data-value="treasury"]')
  await page.waitForSelector('#policyContent .story')
  await page.waitForSelector('#newsContent .story')
  assert.equal(await page.locator('.instrument strong').count(),7)
  assert.doesNotMatch(await read('#quotes'),/暂无数据/)
  for(const id of ['us2y','us10y']){
    const text=await read('[data-id="'+id+'"]')
    assert.match(text,/盘中|日终备用/)
    assert.match(text,/bp/)
  }
  assert.match(await read('[data-id="real10y"]'),/日终/)
  await tap('nav a[href="#liquidity"]')
  await page.waitForSelector('#corridor .liq-rates b')
  assert.equal(await page.locator('#liquidity .liq-plot svg').count(),5)
  await tap('#corridor .liq-rates button')
  assert.equal(await page.locator('#corridor .liq-rates [aria-pressed=true]').count(),1)
  await tap('#corridor .liq-rates button')
  await page.waitForSelector('#fundingBrief h3')
  if(await page.locator('#fundingBrief summary').count()){
    await tap('#fundingBrief summary')
    assert.match(await read('#fundingBrief'),/银行准备金/)
  }
  await tap('#liqInfo')
  assert.match(await read('#sheetBody'),/07:00/)
  await tap('#close')
  for(const key of ['corridor','spread','rrp','srf','reserves']){
    await tap('#'+key+' .liq-plot svg')
    await page.waitForSelector('#'+key+' .liq-tip:visible')
    await tap('#'+key+' .method')
    assert.match(await read('#sheetBody'),/原始数据/)
    await tap('#close')
  }
  await tap('nav a[href="#gold"]')
  await page.waitForSelector('#age.fresh')
  const before = await stamp()
  await page.evaluate(()=>{window.holdPrices=true})
  await page.waitForSelector('#age.stale',{timeout:8000})
  assert.equal(await read('#price'),'—')
  assert.equal(await page.textContent('#miniPrice'),'—')
  assert.match(await read('#age'),/过期/)
  assert.match(await read('#levels'),/暂无距离/)
  await page.evaluate(()=>{window.holdPrices=false})
  const recovered = await stamp()
  assert.ok(recovered>before)
  assert.doesNotMatch(await read('#levels'),/暂无距离/)
  await client.setOffline(true)
  await page.waitForSelector('#age.stale',{timeout:9000})
  assert.equal(await read('#price'),'—')
  await client.setOffline(false)
  assert.ok((await stamp())>recovered)
  assert.deepEqual(errors,[])
  console.log('12 档布局、主题、减弱动态、搜索、顶栏报价、蜡烛图与键盘读数、小时切换、美债、五项流动性图表、政策与资讯、行情停更、断网恢复通过')
} finally {
  await browser.close()
}
