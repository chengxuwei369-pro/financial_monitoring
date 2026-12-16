import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {get} from 'node:http'

test('预览仅返回公开页面和时间，拒绝跨站读数据、错误 Host 和私有文件', {timeout:10000}, async t=>{
  const placeholder='test-local-only-never-send'
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:new URL('../',import.meta.url),
    env:{HOST:'127.0.0.1',PORT:'0',JIN10_MCP_TOKEN:placeholder},
    stdio:['ignore','pipe','pipe']
  })
  t.after(()=>{child.kill()})
  const [first]=await once(child.stdout,'data')
  assert.ok(!first.toString().includes(placeholder))
  const address=first.toString().match(/http:.*\//)[0]
  const home=await (await fetch(address)).text()
  assert.match(home,/伦敦现货黄金/)
  assert.doesNotMatch(home,new RegExp(placeholder))
  const time=await (await fetch(address+'api/time')).json()
  assert.ok(Math.abs(Date.now()-time)<3000)
  for(const key of ['.env','.env.example','lib/jin10.mjs','server.mjs','preview/phone-qr.png','package.json']){
    const r=await fetch(address+key)
    assert.equal(r.status,404)
    assert.ok(!(await r.text()).includes(placeholder))
  }
  const request=headers=>new Promise((resolve,reject)=>{
    get(address+'api/time',{headers},res=>{res.resume();resolve(res.statusCode)}).on('error',reject)
  })
  assert.equal(await request({Host:'invalid.test'}),403)
  assert.equal(await request({'Sec-Fetch-Site':'cross-site'}),403)
})
