import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCross } from '../lib/cross.mjs'

// Test-only records. The first two prices in a row are intentionally different
// from the quoted price, as is common for the calculated onshore CNY feed.
const sample = `
var hq_str_DINIW="00:10:08,99.8,100.1,100,0,100,102,99,99.95,美元指数,2025-01-01";
var hq_str_fx_susdjpy="18:01:02,150,151,150,10,150,151,149,150.75,美元兑日元即期汇率,0.50,0.75,0.1,,151,149,,2025-01-02";
var hq_str_fx_susdcny="17:57:14,6.899,6.901,7,10,7,7.01,6.85,6.9,在岸人民币,-1.43,-0.1,0.16,此行情由新浪财经计算得出,0,0,,2025-01-02";
var hq_str_fx_susdcnh="18:01:05,7,7.1,7,10,7,7.1,6.9,7.01,离岸人民币（香港）,0.14,0.01,0.2,,7.2,6.8,,2025-01-02";
`

test('美元指数与汇率均按最新价和昨收计算，使用各自的北京时间', () => {
  const {metrics, errors} = parseCross(sample)
  assert.deepEqual(errors, [])
  const [index, yen, cny, cnh] = metrics
  assert.deepEqual(metrics.map(m => m.id), ['dxy', 'usdjpy', 'usdcny', 'usdcnh'])
  assert.equal(index.time, '2024-12-31T16:10:08.000Z')
  assert.equal(index.change, -0.05)
  assert.equal(yen.value, 150.75)
  assert.equal(yen.pct, 0.5)
  assert.equal(cny.prevClose, 7)
  assert.equal(cny.time, '2025-01-02T09:57:14.000Z')
  assert.equal(cny.change, -0.1)
  assert.equal(cny.pct, -1.428571)
  assert.match(cny.note, /计算的在岸参考价/)
  assert.match(cny.url, /USDCNY\.shtml$/)
  assert.equal(cnh.change, 0.01)
  assert.match(cnh.url, /USDCNH\.shtml$/)
})

test('空行情、品种错配、异常昨收或日期不会替换为零值或抓取时间', () => {
  for (const bad of [
    sample.replace('fx_susdcny', 'USDCNY'),
    sample.replace('在岸人民币', '离岸人民币'),
    sample.replace('6.901,7,', '6.901,0,'),
    sample.replace('6.9,在岸', 'Infinity,在岸'),
    sample.replace('0,0,,2025-01-02', '0,0,,2025-02-30'),
    sample.replace('17:57:14', '23:59:62')
  ]) {
    const {metrics, errors} = parseCross(bad)
    assert.deepEqual(metrics.map(m => m.id), ['dxy', 'usdjpy', 'usdcnh'])
    assert.match(errors[0], /在岸人民币/)
  }
  assert.equal(parseCross('<html>请求失败</html>').metrics.length, 0)
})
