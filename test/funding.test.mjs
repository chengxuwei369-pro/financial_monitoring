import test from 'node:test'
import assert from 'node:assert/strict'
import {fundingBrief} from '../public/funding.mjs'

const now=Date.parse('2026-12-16T10:00:00Z')
function sample(gaps=[1,1,0,-2,-1],loans=[0,0,1,2,0.02]){
  const dates=['08','09','10','11','14'].map(d=>'2026-12-'+d)
  const points=f=>({points:dates.map((d,i)=>[d,...f(i)])})
  return {
    corridor:points(i=>{
      const r=i<2?3.9:4.15
      return [r-0.01,r+gaps[i]/100,r,r-0.15,r-0.15,r+0.1]
    }),
    spread:points(i=>[gaps[i]]),
    rrp:points(()=>[3.29]),
    srf:points(i=>[loans[i]]),
    reserves:{points:[['2026-12-02',2.905422],['2026-12-09',2.992295]]}
  }
}
test('借款利率与准备金利率都上升，不把加息单独判为缺钱，金额与日期换算正确',()=>{
  const a=fundingBrief(sample(),now)
  assert.equal(a.date,'2026-12-14')
  assert.equal(a.week,'2026-12-09')
  assert.match(a.headline,/暂时看不出/)
  assert.match(a.lines[0],/3.91% 升到 4.14%.*4.15%.*低 0.01 个百分点/)
  assert.match(a.lines[1],/200 万美元/)
  assert.match(a.lines[2],/多了 868.73 亿美元/)
})
test('利差与借款同时连续偏高、单项冲高和准备金下降分别解读',()=>{
  const sustained=sample([0,1,2,3,4],[0,0,50,60,70])
  assert.match(fundingBrief(sustained,now).headline,/连续三期/)
  assert.match(fundingBrief(sample(undefined,[0,0,0,0,51]),now).headline,/信号还不一致/)
  const lower=sample()
  lower.reserves.points[1][1]=2.88
  assert.match(fundingBrief(lower,now).headline,/银行准备金在减少/)
  assert.match(fundingBrief(sample([1,0,1,2,3]),now).headline,/相对变贵/)
})
test('上午小计和日期不齐的日度数据不混入已完成的汇总',()=>{
  const a=sample()
  const d='2026-12-15'
  a.srf.partial=true
  a.srf.points.push([d,450])
  a.rrp.points.push([d,2.75])
  a.corridor.points.push([d,4.2,4.3,4.15,4,4,4.25])
  a.spread.points.push([d,15])
  const b=fundingBrief(a,now)
  assert.equal(b.date,'2026-12-14')
  assert.equal(b.partial,true)
  assert.match(b.lines[2],/3.29/)
  a.srf.partial=false
  assert.equal(fundingBrief(a,now).date,d)
  a.rrp.points.pop()
  assert.equal(fundingBrief(a,now).date,b.date)
})
test('过期、缺项、未来日期、周报跳周或同日数字矛盾时不下判断',()=>{
  const unusable=[
    a=>{a.rrp.cached=true},a=>{a.reserves.stale=true},a=>{a.srf=null},
    a=>{a.corridor.points.pop()},a=>{a.spread.points.at(-1)[1]=90},
    a=>{a.reserves.points[1][0]='2026-12-18'},a=>{a.reserves.points[0][0]='2026-11-25'},
    a=>{a.corridor.points.at(-1)[1]=NaN}
  ]
  for(const alter of unusable){
    const a=sample()
    alter(a)
    assert.match(fundingBrief(a,now).headline,/暂时不判断/)
  }
  assert.equal(fundingBrief(sample(),now+6*86400000).date,undefined)
})
