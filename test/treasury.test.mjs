import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchTreasury } from '../lib/treasury.mjs'

const today = '2026-12-14'
const row = (date, two, ten, real) => `<entry><m:properties>
  <d:NEW_DATE m:type="Edm.DateTime">${date}T00:00:00</d:NEW_DATE>
  <d:BC_2YEAR m:type="Edm.Double">${two}</d:BC_2YEAR>
  <d:BC_10YEAR m:type="Edm.Double">${ten}</d:BC_10YEAR>
  <d:TC_10YEAR m:type="Edm.Double">${real}</d:TC_10YEAR>
</m:properties></entry>`
const rates = `<feed>${row('2026-12-11', 4.74, 4.88, 2.79)}${row('2026-12-10', 4.78, 4.93, 2.8)}</feed>`
const bill = {
  cusip: '912797UD7', securityType: 'Bill', securityTerm: '13-Week', originalSecurityTerm: '52-Week',
  offeringAmount: '95000000000', announcementDate: '2026-12-10T00:00:00',
  competitiveAuctionCloseDate: '2026-12-14T00:00:00',
  treasuryOfferingAnnouncementPressReleaseFileName: 'A_20261210_2.pdf'
}
const closing = (record_date, open_today_bal) => ({
  record_date, open_today_bal, close_today_bal: 'null', account_type: 'Treasury General Account (TGA) Closing Balance'
})

async function read(url) {
  if (url.includes('interest-rates')) return rates
  if (url.includes('operating_cash_balance')) return JSON.stringify({ data: [
    { ...closing('2026-12-10', '823025'), account_type: 'Treasury General Account (TGA) Opening Balance' },
    closing('2026-12-09', '823025'), closing('2026-12-10', '805541')
  ] })
  if (url.includes('/upcoming?')) return JSON.stringify([
    bill, { ...bill, cusip: 'future', announcementDate: '2026-12-17' },
    { ...bill, cusip: 'unconfirmed', offeringAmount: '' },
    { ...bill, cusip: 'expired', competitiveAuctionCloseDate: '2026-12-11' }
  ])
  if (url.includes('/auctioned?')) return JSON.stringify([
    { ...bill, highRate: '4.105', highYield: '', bidToCoverRatio: '2.92' },
    { ...bill, cusip: '912810UY2', securityType: 'Bond', securityTerm: '29-Year 11-Month',
      originalSecurityTerm: '30-Year', reopening: 'Yes', highYield: '5.300', highRate: '' }
  ])
  if (url.includes('most-recent-quarterly')) return `
    <h3>DOCUMENTS RELEASED at 3:00 PM Monday,&nbsp;November 2, 2026</h3><a href=/news/press-releases/sb0675>Financing Estimates: 2026 - 4th Quarter</a>
    <h3>DOCUMENTS RELEASED at 8:30 AM Wednesday, November 4, 2026</h3><a href="https://home.treasury.gov/news/press-releases/sb0678">Policy Statement: 2026 - 4th Quarter</a>`
  if (url.endsWith('sb0675')) return 'During the January–March 2027 quarter, Treasury expects to borrow $1.200 trillion in privately-held net marketable debt'
  if (url.endsWith('sb0678')) return 'Treasury is offering $125 billion of Treasury securities to refund approximately $97 billion of privately-held notes.'
  throw Error('Unknown source')
}

test('财政部日终名义和实际收益率分别使用 BC、TC 字段，变化单位是基点', async () => {
  const { metrics, errors } = await fetchTreasury(read, today)
  assert.deepEqual(errors, [])
  assert.deepEqual(metrics.filter(m => m.unit === '%').map(m => [m.id, m.value, m.change, m.time]), [
    ['us2y', 4.74, -4, '2026-12-11'], ['us10y', 4.88, -5, '2026-12-11'], ['real10y', 2.79, -1, '2026-12-11']
  ])
})

test('月初无数据或只有一次观察时，回溯上个月最后交易日并正确跨年', async () => {
  for (const empty of [true, false]) {
    const { metrics } = await fetchTreasury(async url => {
      if (url.endsWith('202701')) {
        if (empty) throw Error('HTTP 404')
        return `<feed>${row('2027-01-04', 4.8, 4.79, 2.65)}</feed>`
      }
      if (url.endsWith('202612')) return `<feed>${row('2026-12-31', 4.78, 4.7, 2.6)}${row('2026-12-30', 4.75, 4.69, 2.6)}</feed>`
      return read(url)
    }, '2027-01-04')
    const two = metrics.find(m => m.id === 'us2y')
    assert.equal(two.time, empty ? '2026-12-31' : '2027-01-04')
    assert.equal(two.change, empty ? 3 : 2)
  }
})

test('财政部 DTS 自 2022 年 4 月起取 Closing Balance 行的 open_today_bal，百万美元转亿美元', async () => {
  const { metrics, items } = await fetchTreasury(read, today)
  const tga = metrics.find(m => m.id === 'tga')
  assert.equal(tga.value, 8055.41)
  assert.equal(tga.change, -174.84)
  assert.match(tga.url, /DailyTreasuryStatement_20261210\.pdf$/)
  assert.match(items.find(item => item.kind === 'tga').summary, /减少 174.84 亿美元/)
})

test('仅提醒已公布规模的发债计划，区分国库券贴现率和长期国债收益率，重复轮询保持相同 ID', async () => {
  const { items } = await fetchTreasury(read, today)
  const plans = items.filter(i => i.kind === 'issuance')
  assert.equal(plans.length, 1)
  assert.equal(plans[0].time, '2026-12-10')
  assert.match(plans[0].title, /13 周国库券拟发行 950 亿美元/)
  assert.match(plans[0].url, /2026\/A_20261210_2\.pdf$/)
  const results = items.filter(i => i.kind === 'auction')
  assert.match(results[0].summary, /最高贴现率 4.105%，投标倍数 2.92/)
  assert.match(results[1].title, /30 年期美债续发/)
  assert.match(results[1].summary, /最高中标收益率 5.300%/)
  const ids = items.map(item => item.id)
  assert.equal(new Set(ids).size, ids.length)
  assert.deepEqual(ids, (await fetchTreasury(read, today)).items.map(item => item.id))
})

test('季度融资预估和再融资声明分别链接对应原文，净借款与到期偿还分开', async () => {
  const { items } = await fetchTreasury(read, today)
  const borrowing = items.find(i => i.kind === 'borrowing')
  const refunding = items.find(i => i.kind === 'refunding')
  assert.equal(borrowing.time, '2026-11-02')
  assert.match(borrowing.summary, /2027 年第 1 季度 12,000 亿美元/)
  assert.equal(refunding.url, 'https://home.treasury.gov/news/press-releases/sb0678')
  assert.match(refunding.summary, /1,250 亿美元.*偿还约 970 亿美元/)
})

test('部分来源不可用或最新字段缺失时，保留其余数据，绝不转为零或错误沿用旧值', async () => {
  const { metrics, items, errors } = await fetchTreasury(async url => {
    if (url.includes('operating_cash_balance')) return JSON.stringify({ data: [closing(today, 'null')] })
    if (url.includes('real_yield_curve')) return '<html>no data</html>'
    if (url.includes('yield_curve')) return rates.replace('4.74', '')
    if (url.endsWith('sb0678')) throw Error('HTTP 503')
    return read(url)
  }, today)
  assert.deepEqual(metrics.map(m => m.id), ['us10y'])
  assert.equal(errors.length, 4)
  assert.match(items.find(i => i.kind === 'refunding').summary, /详见财政部原文/)
})

test('跨月前值断源时显示本期值且变动置空，超期日报保留日期并警告', async () => {
  const { metrics, errors } = await fetchTreasury(async url => {
    if (url.endsWith('202701')) return `<feed>${row('2027-01-04', 4.8, 4.79, 2.65)}</feed>`
    if (url.endsWith('202612')) throw Error('HTTP 500')
    return read(url)
  }, '2027-01-04')
  const two = metrics.find(m => m.id === 'us2y')
  assert.equal(two.value, 4.8)
  assert.equal(two.change, null)
  assert.ok(errors.some(error => error.includes('前一日数据')))
  assert.ok(errors.some(error => error.includes('现金余额数据已超过 7 天未更新')))
})
