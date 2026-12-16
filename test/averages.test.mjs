import test from 'node:test'
import assert from 'node:assert/strict'
import {hourlyAverages,hourlyState,periods} from '../public/averages.mjs'
const h=3600000
const points=Array.from({length:700},(_,i)=>[(i+1)*h,i+1])
test('EMA 首值为完整窗口均值，使用标准平滑系数逐小时更新',()=>{
  const rows=hourlyAverages([...points.slice(0,200),[201*h,300]],201*h)
  for(const [index,n] of periods.entries()){
    assert.equal(rows[n-2][2+index],null)
    assert.equal(rows[n-1][2+index],(n+1)/2)
    const prev=200-(n-1)/2
    assert.ok(Math.abs(rows[200][2+index]-(prev+(300-prev)*2/(n+1)))<1e-10)
  }
})
test('独立标的、跨周末、未来小时、乱序、异常值及重复时间',()=>{
  const rows=hourlyAverages([...points,[700*h,120],[701*h,NaN],[698*h,900],[750*h,701],[751*h,702]],750*h)
  assert.equal(rows.length,701)
  assert.equal(rows.at(-1)[4],601.5)
  const xau=hourlyAverages(points.map(([t])=>[t,3200]),700*h)
  assert.deepEqual(xau.at(-1).slice(1),[3200,3200,3200,3200])
  assert.match(hourlyState(xau,700*h),/很近/)
  assert.match(hourlyState(rows,750*h),/之上/)
})
test('小时线过期、读取失败和预热不足时不推断趋势',()=>{
  const rows=hourlyAverages(points,700*h)
  assert.match(hourlyState(rows.slice(0,199),199*h),/不足/)
  assert.match(hourlyState(rows,701*h-1),/之上/)
  assert.match(hourlyState(rows,701*h),/延迟/)
  assert.match(hourlyState(rows,699*h),/延迟/)
  assert.match(hourlyState(rows,702*h),/延迟/)
  assert.match(hourlyState(rows,700*h,true),/延迟/)
})
