import { getText } from './net.mjs'

const treasury = 'https://home.treasury.gov'
const rates = treasury + '/resource-center/data-chart-center/interest-rates'
const quarterly = treasury + '/policy-issues/financing-the-government/quarterly-refunding/most-recent-quarterly-refunding-documents'
const cash = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance?sort=-record_date&page%5Bsize%5D=12'
const direct = 'https://www.treasurydirect.gov'
const securities = direct + '/TA_WS/securities/'
const easternDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' })
const newest = (a, b) => b.time.localeCompare(a.time)
const money = n => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + ' 亿美元'

function number(value) {
  // Fiscal Data serializes missing numbers as "null"; TreasuryDirect uses "".
  return /^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(+value) ? +value : null
}

function dateOf(value) {
  const day = value?.slice(0, 10)
  return /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) ? day : null
}

function parseYields(xml, today) {
  if (!/<feed\b/.test(xml)) throw Error('收益率格式异常')
  const rows = []
  for (const [entry] of xml.matchAll(/<entry\b[^>]*>[\s\S]*?<\/entry>/g)) {
    const fields = {}
    for (const [, key, value] of entry.matchAll(/<d:(NEW_DATE|BC_2YEAR|BC_10YEAR|TC_10YEAR)\b[^>]*>([^<]+)<\/d:\1>/g)) {
      fields[key] = value.trim()
    }
    const time = dateOf(fields.NEW_DATE)
    if (time && time <= today) rows.push({ time, ...fields })
  }
  return rows.sort(newest)
}

async function yields(read, today, real) {
  const curve = real ? 'daily_treasury_real_yield_curve' : 'daily_treasury_yield_curve'
  const load = async month => parseYields(await read(
    `${rates}/pages/xml?data=${curve}&field_tdr_date_value_month=${month}`
  ), today)
  const monthOf = day => day.slice(0, 7).replace('-', '')
  const startOfMonth = Number(today.slice(8)) <= 8
  const rows = await load(monthOf(today)).catch(error => {
    // Treasury returns HTTP 404 until the first observation of a new month.
    if (startOfMonth && error.message === 'HTTP 404') return []
    throw error
  })
  // A new month can start on a holiday. Keep the previous market observation for changes.
  if (rows.length < 2 && startOfMonth) {
    const lastDay = new Date(Date.parse(today.slice(0, 7) + '-01') - 86400000)
    rows.push(...await load(monthOf(lastDay.toISOString())).catch(() => []))
  }
  const [now, previous] = rows
  if (!now) throw Error('没有日终数据')
  const fields = real ? [['TC_10YEAR', 'real10y', '10 年实际收益率']] :
    [['BC_2YEAR', 'us2y', '2 年期美债'], ['BC_10YEAR', 'us10y', '10 年期美债']]
  const metrics = [], errors = []
  for (const [field, id, label] of fields) {
    const value = number(now[field])
    const prior = number(previous?.[field])
    if (value === null) {
      errors.push(`${label}缺少最新数据`)
      continue
    }
    if (prior === null) errors.push(`${label}缺少前一日数据`)
    metrics.push({
      id, label, value, unit: '%', change: prior === null ? null : Math.round((value - prior) * 100),
      time: now.time, source: '美国财政部 · 日终',
      url: `${rates}/TextView?type=${curve}&field_tdr_date_value_month=${monthOf(now.time)}`
    })
  }
  return { metrics, errors }
}

async function balance(read, today) {
  // DTS Table I since April 2022: the *closing* row's opening columns hold the close, in millions.
  const [now, previous] = JSON.parse(await read(cash)).data
    .filter(row => row.account_type === 'Treasury General Account (TGA) Closing Balance')
    .map(row => ({ time: dateOf(row.record_date), millions: number(row.open_today_bal) }))
    .filter(row => row.time && row.time <= today).sort(newest)
  if (!now || now.millions === null) throw Error('TGA 缺少收盘余额')
  const { time, millions } = now
  const value = millions / 100
  const change = previous?.millions == null ? null : (millions - previous.millions) / 100
  const source = '美国财政部 · DTS'
  const url = `https://fiscaldata.treasury.gov/static-data/published-reports/dts/DailyTreasuryStatement_${time.replaceAll('-', '')}.pdf`
  const comparison = change === null ? '' : change === 0 ? '，较前一报告日持平' :
    `，较前一报告日${change > 0 ? '增加' : '减少'} ${money(Math.abs(change))}`
  return {
    metrics: [{ id: 'tga', label: '财政部现金余额', unit: '亿美元', value, change, time, source, url }],
    items: [{
      id: 'tga-' + time, category: 'treasury', kind: 'tga', tag: '现金余额', level: 'info',
      title: '财政部公布 TGA 日终余额', summary: `财政部一般账户余额 ${money(value)}${comparison}。`,
      time, source, url
    }]
  }
}

function securityName(row) {
  const bill = row.securityType === 'Bill'
  const term = (bill ? row.securityTerm : row.originalSecurityTerm || row.securityTerm)
    .replaceAll('-Year', ' 年').replaceAll('-Month', ' 个月').replaceAll('-Week', ' 周').replaceAll('-Day', ' 天')
  const type = row.inflationProtected === 'Yes' ? '通胀保值债' : row.floatingRate === 'Yes' ? '浮息债' :
    bill ? '国库券' : '期美债'
  return term + type + (!bill && row.reopening === 'Yes' ? '续发' : '')
}

async function auctions(read, today, results) {
  const rows = JSON.parse(await read(securities + (results ? 'auctioned?format=json&pagesize=5' : 'upcoming?format=json')))
  const items = []
  for (const row of rows) {
    const day = dateOf(row.competitiveAuctionCloseDate)
    const time = results ? day : dateOf(row.announcementDate)
    const amount = number(row.offeringAmount)
    // The upcoming feed also lists tentative future offerings, without a confirmed amount.
    if (!time || !day || time > today || !(amount > 0) || !row.cusip || !row.securityTerm) continue
    if (!results && day < today) continue
    const file = results ? row.treasuryAuctionResultsPressReleaseFileName : row.treasuryOfferingAnnouncementPressReleaseFileName
    const url = /^(?:A|R)_\d{8}_\d+\.pdf$/.test(file)
      ? `${direct}/instit/annceresult/press/preanre/${file.slice(2, 6)}/${file}`
      : direct + (results ? '/auctions/announcements-data-results/' : '/auctions/upcoming/')
    const kind = results ? 'auction' : 'issuance'
    const term = securityName(row)
    const size = money(amount / 1e8)
    const facts = []
    if (results) {
      if (number(row.highYield) !== null) facts.push(`最高中标收益率 ${row.highYield}%`)
      if (number(row.highRate) !== null) facts.push(`最高贴现率 ${row.highRate}%`)
      if (number(row.bidToCoverRatio) !== null) facts.push(`投标倍数 ${row.bidToCoverRatio}`)
      if (!facts.length) continue
    }
    items.push({
      id: `${kind}-${day}-${row.cusip}`, category: 'treasury', kind, time,
      tag: results ? '拍卖结果' : '发债计划', level: row.securityType === 'Bill' ? 'info' : 'medium',
      title: results ? `${term}拍卖结果` : `${term}拟发行 ${size}`,
      summary: results ? `计划发行 ${size}，${facts.join('，')}。` : `拍卖日 ${day}（美东），债券代码 ${row.cusip}。`,
      source: 'TreasuryDirect', url
    })
  }
  if (results && !items.length) throw Error('没有已公布的拍卖结果')
  return { items }
}

function quarterlySummary(html, borrowing) {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&ndash;|[–—]/g, '-').replace(/\s+/g, ' ')
  const amount = (n, unit) => money(Number(n.replaceAll(',', '')) * (unit.toLowerCase() === 'trillion' ? 10000 : 10))
  if (borrowing) {
    const estimates = []
    for (const [, month, year, value, unit] of text.matchAll(/During the (January|April|July|October)\s*-\s*\w+ (\d{4}) quarter, Treasury expects to borrow \$([\d,.]+) (billion|trillion) in privately.held net marketable debt/gi)) {
      const q = ['january', 'april', 'july', 'october'].indexOf(month.toLowerCase()) + 1
      estimates.push(`${year} 年第 ${q} 季度 ${amount(value, unit)}`)
    }
    if (estimates.length) return `预计向私人部门净发行可交易国债，${estimates.slice(0, 2).join('，')}。`
  } else {
    const match = text.match(/Treasury is offering \$([\d,.]+) (billion|trillion) of Treasury securities to refund approximately \$([\d,.]+) (billion|trillion) of privately-held/i)
    if (match) return `本轮拟发行 ${amount(match[1], match[2])}国债，用于偿还约 ${amount(match[3], match[4])}到期债务。`
  }
  return borrowing ? '已公布季度净借款与季末现金余额预估，详见财政部原文。' : '已公布季度再融资安排及各期限发债计划，详见财政部原文。'
}

const releaseCache = new Map()
async function releaseText(read, url) {
  const cached = releaseCache.get(url)
  if (read === getText && cached?.expires > Date.now()) return cached.text
  const text = await read(url, { timeout: 4500 })
  if (read === getText) {
    for (const [key, entry] of releaseCache) if (entry.expires <= Date.now()) releaseCache.delete(key)
    releaseCache.set(url, { text, expires: Date.now() + 3600000 })
  }
  return text
}

async function refunding(read, today) {
  const html = (await read(quarterly, { timeout: 6500 })).replace(/&nbsp;|&#160;/g, ' ')
  const docs = []
  for (const section of html.split(/<h[2-4]\b[^>]*>/i)) {
    const published = section.match(/^\s*DOCUMENTS RELEASED[^<]*?([A-Za-z]+\s+\d{1,2},\s+\d{4})/i)
    if (!published) continue
    const time = new Date(published[1] + ' UTC').toISOString().slice(0, 10)
    if (time > today) continue
    const link = section.match(/<a\b[^>]*?href=["']?(?:https:\/\/home\.treasury\.gov)?(\/news\/press-releases\/[a-z0-9]+)["']?[^>]*>\s*(Financing Estimates|Policy Statement)\b/i)
    if (!link) continue
    const borrowing = /^financing/i.test(link[2])
    docs.push({ time, url: treasury + link[1], borrowing })
  }
  if (!docs.length) throw Error('未识别季度公告')
  const errors = []
  const items = await Promise.all(docs.map(async ({ time, url, borrowing }) => {
    const detail = await releaseText(read, url).catch(() => {
      errors.push(borrowing ? '财政部借款预估正文暂不可用' : '财政部再融资声明正文暂不可用')
      return ''
    })
    return {
      id: 'treasury-' + url.split('/').at(-1), category: 'treasury', kind: borrowing ? 'borrowing' : 'refunding',
      tag: borrowing ? '借款预估' : '季度再融资', level: 'high', time, url, source: '美国财政部',
      title: borrowing ? '财政部更新季度净借款预估' : '财政部发布季度再融资声明',
      summary: quarterlySummary(detail, borrowing)
    }
  }))
  return { items, errors }
}

export async function fetchTreasury(read = getText, today = easternDay.format(new Date())) {
  const feeds = {
    '美债名义收益率': yields(read, today, false),
    '美债实际收益率': yields(read, today, true),
    '财政部 TGA': balance(read, today),
    '美债发行公告': auctions(read, today, false),
    '美债拍卖结果': auctions(read, today, true),
    '财政部季度融资公告': refunding(read, today)
  }
  const output = { items: [], metrics: [], errors: [] }
  const results = await Promise.allSettled(Object.values(feeds))
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      output.errors.push(Object.keys(feeds)[index] + '暂不可用')
      return
    }
    for (const key of Object.keys(output)) output[key].push(...(result.value[key] || []))
  })
  // A successful HTTP response may still contain old data. Allow for long holiday weekends.
  for (const metric of output.metrics) {
    if (Date.parse(today) - Date.parse(metric.time) > 7 * 86400000) {
      output.errors.push(`${metric.label}数据已超过 7 天未更新`)
    }
  }
  output.items.sort(newest)
  return output
}
