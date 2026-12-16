import test from 'node:test'
import assert from 'node:assert/strict'
import { classifyFed, fetchFed, parseBalance, parsePlan, parsePurchases } from '../lib/fed.mjs'

test('Only an explicit easing decision in a statement qualifies', () => {
  const qe = 'The Committee decided to launch a new round of quantitative easing.'
  const tag = text => classifyFed('statement', text)[0]
  assert.equal(tag(qe), '正式宽松')
  assert.equal(classifyFed('minutes', qe)[0], '购债讨论')
  assert.equal(tag('The Committee decided not to resume quantitative easing.'), '购债线索')
  assert.equal(tag('If the Committee decided to launch quantitative easing, yields could decline.'), '购债线索')
  assert.equal(tag('The Committee will increase its holdings of Treasury securities and agency mortgage-backed securities.'), '正式购债')
  assert.equal(tag('Purchases of Treasury bills to maintain ample reserves.'), '准备金管理')
  assert.equal(tag('The Committee decided to lower the target range. Total assets grew.'), '议息声明')
  assert.equal(tag('The Committee decided to reduce the monthly pace of its net asset purchases.'), '购债减速')
  assert.equal(tag('The Committee will continue reducing its holdings.'), '缩表')
  assert.equal(tag('The Committee decided to conclude the reduction of its aggregate securities holdings.'), '停止缩表')
})

const htmlRow = (...cells) => '<tr>' + cells.map(c => '<td>' + c + '</td>').join('') + '</tr>'
const h41 = `Release Date: December 10, 2026
    <table>${htmlRow('Total assets', '0', '10', '11')}</table>
    Consolidated Statement of Condition of All Federal Reserve Banks
    <span>Millions</span> of dollars
    <table>${htmlRow('Assets, liabilities, and capital', '', 'Wednesday<br>Dec 9, 2026', 'Change since')}
    ${htmlRow('Total assets', '(0)', '6,743,107', '<span>+</span>&#xa0;5,334', '203,804')}</table>`

test('H.4.1 distinguishes the statement date, release date, and weekly vs annual change', () => {
  const {items: [item], metrics: [metric]} = parseBalance(h41)
  assert.equal(item.time, '2026-12-10')
  assert.equal(item.tag, '资产负债表')
  assert.equal(metric.time, '2026-12-09')
  assert.equal(metric.value, 67431.07)
  assert.equal(metric.change, 53.34)
  assert.equal(parseBalance(h41.replace('+', '−')).metrics[0].change, -53.34)
  assert.throws(() => parseBalance(h41.replace('5,334', 'N/A')))
  assert.throws(() => parseBalance(h41.replace('Millions', 'Billions')))
})

test('NY Fed distinguishes planned reserve additions, reinvestments and zero RMP', () => {
  const plan = detail => parsePlan('<table id="pagination-table">' + htmlRow('12/14/2026 -<br>1/14/2027',
    '$12.4 billion in reinvestment purchases and ' + detail + ' reserve management purchases.') + '</table>').items[0]
  const active = plan('$10 billion in')
  const none = plan('no')
  assert.equal(active.time, '2026-12-14')
  assert.equal(active.tag, '准备金管理')
  assert.match(active.summary, /再投资约 124 亿.*准备金管理购债约 100 亿/)
  assert.match(none.summary, /无准备金管理购债/)
  assert.notEqual(active.id, none.id)
  assert.throws(() => parsePlan('<table></table>'))
})

test('NY Fed shows accepted par, excluding sales and announcements', () => {
  const operation = {
    operationDirection: 'P', operationId: 'OR 120726 1', operationDate: '2026-12-07',
    auctionStatus: 'Results', totalParAmtSubmitted: '40133000000', totalParAmtAccepted: '3511000000'
  }
  const json = JSON.stringify({treasury: {auctions: [
    operation, {...operation, operationDirection: 'S'}, {...operation, auctionStatus: 'Announced'}
  ]}})
  const {items} = parsePurchases(json)
  assert.equal(items.length, 1)
  assert.match(items[0].title, /35\.11 亿美元/)
  assert.match(items[0].url, /startDate=2026-12-07/)
  assert.throws(() => parsePurchases(json.replace('3511000000', '')))
})

test('Latest policy releases survive partial outages with stable publication ids', async () => {
  const item = (title, code) => `<item><title>${title}</title>
    <link><![CDATA[https://www.federalreserve.gov/newsevents/pressreleases/monetary${code}.htm]]></link>
    <pubDate>Wed, 9 Dec 2026 19:00:00 GMT</pubDate></item>`
  const read = async url => {
    if (url.endsWith('.xml')) return [
      item('Minutes of the Board discount rate meeting', '20261201a'),
      item('Federal Reserve issues FOMC statement', '20261209a'),
      item('Minutes of the Federal Open Market Committee', '20261118a'),
      item('Federal Reserve issues FOMC statement', '20261028a')
    ].join('')
    if (url.endsWith('/h41/current/')) return h41
    if (url.endsWith('20261209a.htm')) return `<div id="content">
      The Committee decided to lower the target range for the federal funds rate by 1/4 percentage point to 3-1/2 to 3‑3/4 percent.
      <a href="/newsevents/pressreleases/monetary20261209a1.htm">Note</a></div>`
    if (url.endsWith('a1.htm')) return '<div id="content">Reserve management purchases.</div>'
    throw Error('offline')
  }
  const {items, errors} = await fetchFed(read)
  assert.deepEqual(items.map(item => item.id), (await fetchFed(read)).items.map(item => item.id))
  assert.equal(items.length, 3)
  assert.equal(errors.length, 3)
  const statement = items.find(item => item.kind === 'statement')
  assert.equal(statement.time, '2026-12-09T19:00:00.000Z')
  assert.match(statement.title, /降息至 3\.5%–3\.75%/)
  assert.equal(statement.tag, '准备金管理')
  assert.equal(items.find(item => item.kind === 'minutes').tag, '待核实')
})
