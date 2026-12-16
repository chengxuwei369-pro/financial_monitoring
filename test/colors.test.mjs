import {test} from 'node:test'
import assert from 'node:assert/strict'
import {color,signalColor,zoneColor} from '../public/ui.mjs'

test('各项日变化与技术信号使用同一方向，零值和超买超卖保持中性',()=>{
  assert.deepEqual([1,-1,0,null].map(color),['up','down','',''])
  assert.deepEqual(['golden','bullish','death','bearish','overbought','oversold'].map(signalColor),['up','up','down','down','',''])
})
test('收盘突破或跌破后按实际方向变色，收复时还原',()=>{
  for(const side of ['support','resistance']){
    const z={side},a=side==='support'?'up':'down'
    assert.equal(zoneColor(z),a)
    z.broken=100
    assert.equal(zoneColor(z),side==='support'?'down':'up')
    z.recovered=200
    assert.equal(zoneColor(z),a)
  }
  assert.equal(zoneColor(null),'')
})
