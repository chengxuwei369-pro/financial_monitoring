import test from 'node:test'
import assert from 'node:assert/strict'
import {parseBonds} from '../lib/yields.mjs'
import {selectBond} from '../public/bonds.mjs'
const t=Date.parse('2026-12-15T11:55:00Z')
const raw=JSON.stringify({code:20000,data:{
  fields:['prod_code','update_time','prod_name','preclose_px','last_px'],
  snapshot:{'US2YR.OTC':['US2YR.OTC',t/1000,'美国2年期国债收益率',4.731,4.729],
    'US10YR.OTC':['US10YR.OTC',t/1000-10,'美国10年期国债收益率',4.85,4.867]}
}})
test('美债盘中收益率使用各自的报价时间和昨收，日变动转换为 bp',()=>{
  const {metrics,errors}=parseBonds(raw,t)
  assert.deepEqual(errors,[])
  assert.deepEqual(metrics.map(m=>[m.id,m.value,m.change,Date.parse(m.time)]),
    [['us2y',4.729,-0.2,t],['us10y',4.867,1.7,t-10000]])
})
test('错品种、缺失值、未来时间、非收益率不得显示',()=>{
  for(const bad of [raw.replace('美国2年期国债收益率','美国10年期国债收益率'),raw.replace('4.729','null'),
    raw.replace('4.731','null'),raw.replace(t/1000,t/1000+5),raw.replace('4.729','124.5')]){
    const data=parseBonds(bad,t)
    assert.deepEqual(data.metrics.map(m=>m.id),['us10y'])
    assert.equal(data.errors.length,1)
  }
})
test('日终更新不覆盖有效盘中报价。停更、失败时回退并标识',()=>{
  const q=parseBonds(raw,t).metrics[0],daily={id:'us2y',value:4.7}
  assert.equal(selectBond(q,daily,t+60000),q)
  for(const old of [{...q,cached:true},null,{...q,time:'invalid'}])
    assert.deepEqual(selectBond(old,daily,t),{...daily,fallback:true})
  assert.equal(selectBond(q,daily,t+120001).fallback,true)
  assert.equal(selectBond(q,null,t+120001).cached,true)
  assert.equal(selectBond(null,null,t),null)
})
