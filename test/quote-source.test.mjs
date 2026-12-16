import test from 'node:test'
import assert from 'node:assert/strict'
import {createQuoteSource} from '../lib/quote-source.mjs'
const signal=new AbortController().signal
const fallback=async ()=>({ts:9900,received:10000,bid:3000,ask:3001})
test('无授权直接采用 Swissquote，不访问金十',async()=>{
  let called=false
  const get=createQuoteSource({enabled:false,quote(){called=true}},fallback)
  const q=await get(signal)
  assert.equal(called,false)
  assert.equal(q.source,'Swissquote')
  assert.equal(q.fallback,false)
})
test('金十异常或过期时退回公开源，冷却后重试，只返回公开字段',async()=>{
  for(const fail of [()=>{throw Error('private')},()=>({ts:5000,received:10000,price:3000})]){
    let t=10000,calls=0
    const get=createQuoteSource({enabled:true,quote(){
      if (++calls===1) return fail()
      return {ts:t-50,received:t,price:2999,internal:'private'}
    }},fallback,()=>t)
    assert.deepEqual(await get(signal),{...await fallback(),source:'Swissquote',fallback:true})
    t+=10000
    assert.equal((await get(signal)).fallback,true)
    assert.equal(calls,1)
    t+=50000
    assert.deepEqual(await get(signal),{ts:t-50,received:t,price:2999,source:'金十 MCP'})
  }
})
