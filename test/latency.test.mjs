import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Latency} from '../public/latency.mjs'
import {historyIsCurrent,zoneTitle} from '../public/monitor.mjs'

const packet = i=>({source:'A',ts:i*2000,received:i*2000+50,browser:i*2000+80,frame:i*2000+90})

test('最近 60 个已绘制样本独立计算页面到达间隔、延迟、P95 和最长耗时',()=>{
  const l=new Latency()
  for(let i=1;i<=64;i++)l.add({...packet(i),frame:packet(i).frame+i})
  const stats=l.summary()
  assert.equal(stats.count,60)
  assert.equal(stats.cadence.median,2000)
  assert.equal(stats.toHost.median,50)
  assert.deepEqual(stats.toFrame,{median:124,p95:151,max:154})
  assert.equal(stats.paintWait.median,44)
  assert.equal(stats.skew,false)
})
test('排除逆序、缺失绘制记录，切换源或重新同步后不沿用上一轮样本',()=>{
  const l=new Latency()
  l.add(packet(2))
  l.add(packet(1))
  l.add({...packet(3),frame:undefined})
  assert.equal(l.summary().count,1)
  l.add({...packet(3),source:'B',received:6100})
  assert.equal(l.summary().skew,true)
  assert.equal(l.summary().cadence,null)
  l.reset()
  assert.equal(l.summary().count,0)
})
test('大周期尚未到下一次收盘，若底层分钟线已经停更仍然停止盘中比较',()=>{
  const t=Date.parse('2026-12-15T20:00:00+08:00'),m=60000
  assert.equal(historyIsCurrent(t+11*m,t,15,t+12*m),true)
  assert.equal(historyIsCurrent(t+9*m,t,15,t+12*m),false)
  assert.equal(historyIsCurrent(t+12*m,t,5,t+12*m),false)
  assert.equal(historyIsCurrent(t+13*m,t,15,t+12*m),false)
  assert.equal(historyIsCurrent(null,t,15,t+m),false)
})
test('图表与卡片共用破位后的名称，收复以后才复原',()=>{
  for(const [side,label] of [['resistance','阻力'],['support','支撑']]){
    assert.equal(zoneTitle(null,side),label)
    assert.equal(zoneTitle({side,broken:100}), '原'+label)
    assert.equal(zoneTitle({side,broken:100,recovered:120}),label)
  }
})
