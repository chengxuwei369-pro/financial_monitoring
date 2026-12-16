import { getText } from './net.mjs'

const board = 'https://www.federalreserve.gov'
const feed = board + '/feeds/press_monetary.xml'
const balance = board + '/releases/h41/current/'
const monthly = 'https://www.newyorkfed.org/markets/domestic-market-operations/monetary-policy-implementation/treasury-securities/treasury-securities-operational-details'
const resultsUrl = 'https://markets.newyorkfed.org/api/tsy/purchases/results/summary'
const source = '美联储'
const desk = '纽约联储'

const plain = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' ')
  .replace(/&(?:nbsp|#160|#xa0);/gi, ' ').replace(/[‑–−]/g, '-').replace(/\s+/g, ' ').trim()
const dateOnly = date => new Date(date + ' UTC').toISOString().slice(0, 10)
const fmt = n => n.toLocaleString('zh-CN', {maximumFractionDigits: 2})

function *rows(html) {
  for (const [tr] of html.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    yield [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => plain(m[1]))
  }
}

// H.4.1 table 5 gives Wednesday levels and weekly changes, both in million USD.
// The first table has weekly averages and must not be used for these values.
export function parseBalance(html) {
  const released = dateOnly(html.match(/Release Date:\s*([A-Za-z]+ \d+, \d{4})/i)?.[1])
  const table = html.split('Consolidated Statement of Condition of All Federal Reserve Banks')[1]?.split('</table>')[0]
  if (!table || !/Millions of dollars/i.test(plain(table))) throw Error('H.4.1 table 5')
  const data = [...rows(table)]
  const header = data.find(row => row[0] === 'Assets, liabilities, and capital')
  const time = dateOnly(header?.[2]?.match(/Wednesday (.+)/)?.[1])
  const row = data.find(row => row[0] === 'Total assets')
  const [value, change] = (row?.slice(2, 4) ?? []).map(cell => {
    const raw = cell.replace(/[,\s]/g, '')
    return /^[+-]?\d+$/.test(raw) ? Number(raw) / 100 : NaN
  })
  if (header[3] !== 'Change since' || !(value > 0) || !Number.isFinite(change)) throw Error('H.4.1 columns')
  const url = board + '/releases/h41/' + released.replaceAll('-', '') + '/'
  const metric = {id: 'fedAssets', label: '美联储总资产', value, unit: '亿美元', change, time, source: '美联储 H.4.1', url}
  const delta = change === 0 ? '与上周持平' : `较上周${change > 0 ? '增加' : '减少'} ${fmt(Math.abs(change))} 亿美元`
  const item = {
    id: 'fed-balance-' + time, kind: 'balance', level: 'info', tag: '资产负债表', time: released, source: metric.source, url,
    title: `美联储总资产${delta}`,
    summary: `截至 ${time}，总资产 ${fmt(value)} 亿美元。单周变化不足以判断 QE。`
  }
  return {items: [item], metrics: [metric]}
}

export function parsePlan(html) {
  for (const [period, details] of rows(html.split('id="pagination-table"')[1]?.split('</table>')[0] ?? '')) {
    const dates = period?.match(/^(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*(\d{1,2}\/\d{1,2}\/\d{4})$/)
    if (!dates || !details) continue
    const time = dateOnly(dates[1])
    const end = dateOnly(dates[2])
    const reinvest = details.match(/\$([\d.]+) billion in reinvestment purchases/i)?.[1]
    const reserve = details.match(/\$([\d.]+) billion in reserve management purchases/i)?.[1]
    let tag = '购债计划'
    let summary = '操作内容详见纽约联储公告，政策目的待核实。'
    if (reinvest && (reserve || /no reserve management purchases/i.test(details))) {
      tag = '准备金管理'
      const rmp = reserve ? `准备金管理购债约 ${fmt(reserve * 10)} 亿美元` : '无准备金管理购债'
      summary = `再投资约 ${fmt(reinvest * 10)} 亿美元，${rmp}。此类操作不代表启动 QE。`
    } else if (/will not conduct any Treasury securities operations/i.test(details)) {
      summary = '本期未安排国债操作。'
    } else if (/small value operations/i.test(details)) {
      summary = '本期安排小额操作，详见纽约联储公告。'
    }
    return {items: [{
      id: `fed-plan-${time}-${end}-${reinvest ?? ''}-${reserve ?? ''}`, kind: 'plan', time,
      title: `国债购入计划 · ${time.slice(5)} 至 ${end.slice(5)}`, summary, url: monthly, source: desk, tag, level: 'medium'
    }]}
  }
  throw Error('No operation period')
}

export function parsePurchases(json) {
  const items = JSON.parse(json).treasury.auctions
    .filter(row => row.operationDirection === 'P' && row.auctionStatus === 'Results' && !/agency/i.test(row.operationType))
    .map(row => {
      const {operationId, operationDate, totalParAmtAccepted} = row
      if (!operationId || !/^\d{4}-\d\d-\d\d$/.test(operationDate) || !/^\d+$/.test(totalParAmtAccepted)) throw Error('Purchase format')
      return {
        id: 'fed-purchase-' + operationId.replaceAll(' ', '-'), kind: 'purchase', time: operationDate,
        title: `纽约联储购入${row.operationType?.includes('Bill') ? '短期' : ''}国债 ${fmt(totalParAmtAccepted / 1e8)} 亿美元`,
        summary: `操作编号 ${operationId}，金额为获接受的票面总额。政策目的需对照当期计划。`,
        source: desk, tag: '购债结果', level: 'info',
        url: `${resultsUrl}/search.json?startDate=${operationDate}&endDate=${operationDate}&securityType=treasury`
      }
    })
  if (!items.length) throw Error('No results')
  return {items}
}

// A rise in assets, a rate cut, or mentions in minutes never confirm QE.
// Use narrow affirmative expressions in the statement itself for that label.
export function classifyFed(kind, text) {
  const reserves = /reserve management purchases|(?:purchas\w*|Treasury bills)[^.]{0,180}ample (?:level of |supply of )?reserves?/i.test(text)
  const discussed = /quantitative easing|large-scale asset purchases|policy accommodation by purchasing|asset purchases?[^.]{0,170}(?:accommodation|easing)|discuss\w* [^.]{0,80}(?:asset purchases|purchases of Treasury securities)/i.test(text)
  if (kind === 'minutes') {
    if (discussed) return ['购债讨论', '纪要涉及购债与政策宽松，具体决策以议息声明为准。']
    if (reserves) return ['准备金管理', '纪要涉及维护充足准备金的操作，不能据此认定 QE。']
    return ['会议纪要', '会议纪要已公布，点击查看政策讨论原文。']
  }
  if (/decided to (?:reduce|slow|end) (?:the )?(?:monthly )?(?:pace of )?(?:its )?(?:net )?asset purchases/i.test(text))
    return ['购债减速', '声明宣布放缓或结束资产购买。']
  if (/decided to (?:conclude|end|stop) (?:the reduction of|reducing) its [^.]{0,40}holdings/i.test(text))
    return ['停止缩表', '声明宣布结束缩表，尚需另行确认新增购债安排。']
  if (/Committee (?:will (?:continue )?reduc(?:e|ing)|decided to (?:begin reducing|reduce)) its holdings/i.test(text))
    return ['缩表', '声明明确将减少证券持仓。']
  const decisions = text.split(/(?<=[.!?])\s+/).filter(line =>
    !/\b(?:if|unless|would|might|could|discussed|considered|hypothetical)\b/i.test(line))
  if (decisions.some(s => /Committee (?:agreed|decided)(?: today)? to (?:increase policy accommodation by purchasing|(?:begin|resume|launch|restart|expand) (?:a (?:new )?(?:round|program) of )?quantitative easing)/i.test(s)))
    return ['正式宽松', '声明明确通过资产购买实施宽松，规模与期限请核对原文。']
  if (reserves) return ['准备金管理', '短债操作旨在维持充足准备金，不能据此认定 QE。']
  if (decisions.some(s => /(?:Committee|Federal Reserve) will (?:continue to )?(?:increase its holdings of|purchase) (?:additional )?Treasury securities[^.]{0,125}mortgage-backed securities/i.test(s)))
    return ['正式购债', '声明明确购入国债和机构抵押贷款支持证券，政策目的及规模见原文。']
  if (discussed) return ['购债线索', '声明提及资产购买，需核对政策目的与执行条件。']
  return ['议息声明', '声明已公布，点击查看政策决定与实施说明。']
}

function rateDecision(text) {
  const match = text.match(/Committee decided to (raise|lower|maintain|keep) the target range for the federal funds rate (?:by [\d/.-]+ percentage points? )?(?:at|to) ([\d/.-]+) to ([\d/.-]+) percent/i)
  if (!match) return ''
  function rate(raw) {
    if (!raw.includes('/')) return Number(raw)
    const [fraction, integer = 0] = raw.split('-').reverse()
    const [num, den] = fraction.split('/').map(Number)
    return Number(integer) + num / den
  }
  const low = rate(match[2]), high = rate(match[3])
  const action = {raise: '加息至', lower: '降息至', keep: '维持', maintain: '维持'}[match[1].toLowerCase()]
  return Number.isFinite(high) && low < high ? ` · ${action} ${low}%–${high}%` : ''
}

const articles = new Map()
async function article(url, read) {
  const cached = articles.get(url)
  if (read === getText && cached && Date.now() < cached.expires) return cached.html
  const html = (await read(url)).split(/id="content"[^>]*>/i)[1]?.split(/id="lastUpdate"/i)[0]
  if (!html) throw Error('Missing article')
  if (read === getText) {
    for (const [key, value] of articles) if (value.expires < Date.now()) articles.delete(key)
    articles.set(url, {expires: Date.now() + 15 * 60_000, html})
  }
  return html
}

async function fomc(read) {
  const xml = await read(feed)
  const latest = new Map()
  for (const [block] of xml.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const field = key => plain(block.match(new RegExp(`<${key}>([\\s\\S]*?)</${key}>`))?.[1] ?? '')
    const name = field('title')
    const statement = /issues FOMC statement/i.test(name)
    const kind = statement ? 'statement' : 'minutes'
    if (!statement && !/^Minutes of the Federal Open Market Committee/i.test(name)) continue
    const url = field('link')
    const code = url.match(/^https:\/\/www\.federalreserve\.gov\/newsevents\/pressreleases\/(monetary\d{8}[a-z])\.htm$/)?.[1]
    if (!code || latest.has(kind) || !Number.isFinite(Date.parse(field('pubDate')))) continue
    latest.set(kind, {
      id: 'fed-' + code, kind, url, source, time: new Date(field('pubDate')).toISOString(),
      title: statement ? 'FOMC 议息声明' : 'FOMC 会议纪要', level: statement ? 'high' : 'medium'
    })
  }
  const errors = []
  if (!latest.has('statement')) errors.push('美联储订阅缺少议息声明')
  if (!latest.has('minutes')) errors.push('美联储订阅缺少会议纪要')
  const items = await Promise.all([...latest.values()].map(async item => {
    try {
      const press = await article(item.url, read)
      let text = plain(press)
      if (item.kind === 'minutes') {
        const path = press.match(/href="(\/monetarypolicy\/fomcminutes\d{8}\.htm)"/i)?.[1]
        if (!path) throw Error('No minutes')
        item.url = board + path
        text = plain(await article(item.url, read))
      } else {
        item.title += rateDecision(text)
        const path = press.match(/href="(\/newsevents\/pressreleases\/monetary\d{8}[a-z]1\.htm)"/i)?.[1]
        if (path) {
          try { text += ' ' + plain(await article(board + path, read)) }
          catch { errors.push('美联储实施说明暂不可用') }
        }
      }
      const [tag, summary] = classifyFed(item.kind, text)
      return {...item, tag, summary}
    } catch {
      errors.push(item.title + '正文暂不可用')
      return {...item, tag: '待核实', summary: '已收到官方发布通知，正文暂未解析，请查看原文。'}
    }
  }))
  return {items, errors}
}

export async function fetchFed(read = getText) {
  const sources = [
    ['美联储政策订阅', () => fomc(read)],
    ['纽约联储购债计划', async () => parsePlan(await read(monthly))],
    ['纽约联储购债结果', async () => parsePurchases(await read(resultsUrl + '/last/3.json'))],
    ['美联储 H.4.1', async () => parseBalance(await read(balance))]
  ]
  const results = await Promise.all(sources.map(async ([name, fetchData]) => {
    try { return await fetchData() }
    catch { return {errors: [name + '暂不可用']} }
  }))
  return {
    items: results.flatMap(r => r.items ?? []).map(item => ({...item, category: 'fed'})).sort((a, b) => b.time.localeCompare(a.time)),
    metrics: results.flatMap(r => r.metrics ?? []),
    errors: results.flatMap(r => r.errors ?? [])
  }
}
