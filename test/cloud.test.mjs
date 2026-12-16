import test from 'node:test'
import assert from 'node:assert/strict'
import {normalize} from '../lib/cloud-market.mjs'
import {readFile,readdir} from 'node:fs/promises'
import {withHistory} from '../lib/liquidity.mjs'
import {fundingBrief} from '../public/funding.js'
import history from '../lib/liquidity-history.json' with {type:'json'}

test('官方数据失败时仅补缺项，保留原日期且不参与判断',()=>{
  const fresh={...history.rrp,checked:Date.now()}
  const result=withHistory({charts:{rrp:fresh}},history)
  assert.equal(result.charts.rrp,fresh)
  assert.equal(result.charts.spread.cached,true)
  assert.equal(result.charts.spread.checked,history.spread.checked)
  assert.deepEqual(fundingBrief(result.charts),fundingBrief({}))
})

test('云端保留原始时间，双边价取中值，单边缺失不报',()=>{
  const ts=Date.now()-8000,received=Date.now()
  const q={ts,received,bid:3000,ask:3002}
  assert.deepEqual(normalize(q),{...q,price:3001})
  assert.throws(()=>normalize({...q,bid:undefined}))
})
test('网页所有模块使用 JS 类型的扩展名且存在',async()=>{
  const dir=new URL('../public/',import.meta.url)
  const names=await readdir(dir)
  for(const file of names.filter(f=>/\.(js|html)$/.test(f))){
    const text=await readFile(new URL(file,dir),'utf8')
    assert.doesNotMatch(text,/\.mjs/)
    for(const [,name] of text.matchAll(/['"]\.?\/([\w-]+\.js)['"]/g))assert.ok(names.includes(name))
  }
})
