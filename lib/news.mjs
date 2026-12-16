import { createHash } from 'node:crypto'
import { getText } from './net.mjs'

const hour = 3600000
const cns = 'https://www.chinanews.com.cn/rss/'
const wire = 'https://zhibo.sina.com.cn/api/zhibo/feed?zhibo_id=152&page=1&page_size='
const feeds = [
  ['新浪财经', wire + '100', sina, 2],
  ['新浪财经 · 央行', wire + '20&tag_id=7', sina, 24],
  ['金十数据', 'https://www.jin10.com/flash_newest.js', jin10, 2],
  ['中新网国际', cns + 'world.xml', rss, 18],
  ['中新网财经', cns + 'finance.xml', rss, 18]
]

function beijing(value) {
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value)) {
    return Date.parse(value.replace(' ', 'T') + '+08:00')
  }
  return NaN
}

function sina(text) {
  return JSON.parse(text).result.data.feed.list
    .filter(row => /^\d+$/.test(row.id) && !Number(row.is_delete))
    .map(row => ({ ts: beijing(row.create_time), title: row.rich_text, url: 'https://wap.cj.sina.cn/pc/7x24/' + row.id }))
}

function jin10(text) {
  // Parse only the JSON array. Never execute third-party JavaScript.
  const data = text.match(/^\s*var\s+newest\s*=\s*(\[[\s\S]*\])\s*;?\s*$/)?.[1]
  return JSON.parse(data)
    .filter(row => /^\d+$/.test(row.id) && row.data && !row.data.exclusive_to?.length && row.data.tag !== 'VIP')
    .map(row => ({
      ts: beijing(row.time), title: row.data.title || row.data.content,
      url: 'https://flash.jin10.com/detail/' + row.id
    }))
}

function rss(xml) {
  const rows = []
  for (const [item] of xml.matchAll(/<item>[\s\S]*?<\/item>/gi)) {
    const field = name => item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'))?.[1]
      .trim().replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1') ?? ''
    const url = field('link').replace(/^http:/, 'https:')
    if (!/^https:\/\/www\.chinanews\.com(?:\.cn)?\/[\w./-]+\.shtml$/.test(url)) continue
    rows.push({ ts: Date.parse(field('pubDate')), title: field('title'), url })
  }
  return rows
}

function headline(raw) {
  const text = raw.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim().replace(/^金十数据\d+月\d+日讯[，,]?/, '')
  const title = (text.match(/^【([^】]{6,})】/)?.[1] || text.split('。')[0])
    .replace(/^【(?:快讯|突发|快报|金十数据)】/, '')
    .replace(/(?:“[^”]+”|[A-Z]{1,4}-\d+[A-Z]?)(?=(?:武装|侦察)*无人机)/g, '')
    .replace(/，(?:当时|据悉|此外).{10,}$/, '…')
  return title.length > 65 ? title.slice(0, 64) + '…' : title
}

// These are topic labels for following up on the publisher's report, not a trading signal.
function classify(title) {
  if (!/[\u4e00-\u9fff]/.test(title) || /VIP|直播|扫码|优惠|立即观看|点击|课程|研报解读|黄金周|黄金期货|期金|黄金\s*ETF|沪金|金饰|金店|黄金股/i.test(title)) return
  const middleEast = /中东(?!部)|伊朗|美伊|以伊|伊以|以色列|以军|以巴|巴以|加沙|哈马斯|巴勒斯坦|黎巴嫩|真主党|叙利亚|霍尔木兹|波斯湾|红海|胡塞|也门|伊拉克|沙特|科威特|苏伊士|海湾国家/.test(title)
  const abroad = /俄乌|俄罗斯|乌克兰|北约|朝鲜|朝韩|台海|印巴|美军|黑海|南海/.test(title)
  const conflict = /停火|空袭|袭击|开战|封锁|封航|断航|关闭领空|冲突|交火|战争|开火|打击|遇袭|战事|停战|复航|轰炸/.test(title)
  if ((middleEast || abroad) && (conflict || /制裁|和谈|斡旋|和平协议|谈判|核协议|核设施|撤军|增兵|击落|拦截|反击|报复|军事行动|局势|油轮|航运|通航|海峡管控|断供|撤侨/.test(title))) {
    const shipping = /海峡|波斯湾|红海|油轮|航运|通航|封航|复航|苏伊士/.test(title)
    return ['geo', middleEast ? '中东局势' : '地缘风险', conflict ? 'high' : 'medium',
      shipping ? '关注航道通行、原油供应与避险需求。' : '关注后续官方通报及美元和现货金的反应。']
  }
  if (/黄金储备|央行.*(?:购金|买入.*黄金|增持.*黄金|减持.*黄金|出售.*黄金)/.test(title)) {
    return ['macro', '央行储备', 'medium', '关注各国央行披露的黄金储备及其变化。']
  }
  if (/美联储|FOMC|美国联邦储备|联邦基金利率|鲍威尔/i.test(title) ||
      (/日本央行|欧洲央行|英国央行/.test(title) && /通胀|利率|降息|加息|购债|宽松|缩表|紧缩|干预汇市/.test(title))) {
    return ['macro', '央行政策', /利率决议|宣布[加降]息|量化宽松|购债计划/.test(title) ? 'high' : 'medium', '关注利率预期、美元指数及美债实际收益率。']
  }
  if (/美国|美方|全美|非农就业|核心PCE|美债|美财长|美财政部|白宫|特朗普|美元指数/i.test(title) &&
      /CPI|PPI|PCE|GDP|PMI|消费者价格|通胀|非农|失业|就业|零售销售|零售额|收益率|关税|债务上限|财政赤字|政府关门|发债|美元指数|耐用品|消费支出|服务业指数|制造业指数/i.test(title)) {
    return ['macro', '美国宏观', /非农|CPI|PCE|失业率/i.test(title) && !/前瞻|预计|预测/.test(title) ? 'high' : 'medium', '对照美元指数和 2 年期美债收益率。']
  }
  if (/现货黄金|伦敦金|现货金价|国际金价|国际黄金|XAU\/?USD/i.test(title)) {
    return ['gold', '黄金动态', 'medium', '请对照伦敦现货金报价及其更新时间。']
  }
  if (/欧佩克|OPEC|原油|国际油价|石油供应/i.test(title) && /断供|增产|减产|供应中断|禁运|暴涨|暴跌/.test(title)) {
    return ['macro', '能源供应', 'medium', '关注原油供应与通胀预期的变化。']
  }
}

function storyKey(title, ts) {
  // Preserve decimal points, signs and percentages: 0.1% and -0.1% are different news.
  const key = title.normalize('NFKC').replace(/[\s,。:;!?“”"'【】()]/gu, '').toLowerCase()
  // Sanctions often appear as several bulletins with different phrasing. Group only a
  // specified reason and actor pair, keeping proposals, denials and reversals distinct.
  if (/制裁/.test(key) && !/解除|取消|放松|松绑|豁免|否认|未|不|拟|考虑|将|可能|警告|反制/.test(key)) {
    const actors = [...new Set(key.match(/欧盟|美国|英国|联合国|俄罗斯|伊朗|以色列|朝鲜|叙利亚/g))]
    const reason = key.match(/网络攻击|核计划|核扩散|石油出口|能源出口/)?.[0]
    if (actors.length === 2 && reason) return ['制裁', ...actors, reason, Math.floor((ts + 8 * hour) / (24 * hour))].join('-')
  }
  return key
}

async function load([source, url, parse, maxAge], read, now, mcp) {
  const errors = []
  try {
    let parsed
    if (parse === jin10 && mcp?.enabled) {
      try {
        parsed = await mcp.flashes()
        source = '金十 MCP'
      } catch {
        errors.push('金十 MCP 快讯暂不可用，尝试公开快讯')
      }
    }
    parsed ??= parse(await read(url, { timeout: 8000 }))
    // A quiet day can leave the optional central-bank channel empty.
    if (!parsed.length && url.endsWith('&tag_id=7')) return { items: [], errors: [] }
    const rows = parsed.filter(row => typeof row.title === 'string' && Number.isFinite(row.ts) && row.ts <= now)
    if (!rows.length) throw Error('无有效发布时间')
    if (!rows.some(row => now - row.ts <= maxAge * hour)) errors.push(source + '更新可能滞后')
    const items = []
    for (const row of rows) {
      if (now - row.ts > 24 * hour) continue
      const title = headline(row.title)
      const topic = classify(title)
      if (!topic) continue
      const [kind, tag, level, summary] = topic
      const time = new Date(row.ts).toISOString()
      // Keep the same ID if two feeds publish the same title with different punctuation.
      const key = storyKey(title, row.ts)
      const id = 'news-' + createHash('sha256').update(key).digest('hex').slice(0, 24)
      items.push({ id, category: 'news', kind, tag, level, title, summary, time, source, url: row.url })
    }
    return { items, errors }
  } catch {
    return { items: [], errors: [...errors, source + '新闻暂不可用'] }
  }
}

export async function fetchNews(read = getText, now = Date.now(), mcp) {
  const results = await Promise.all(feeds.map(feed => load(feed, read, now, mcp)))
  const seen = new Set()
  const items = results.flatMap(r => r.items).sort((a, b) => b.time.localeCompare(a.time)).filter(item => {
    if (seen.has(item.id) || seen.has(item.url)) return false
    seen.add(item.id)
    seen.add(item.url)
    return true
  })
  return { items: items.slice(0, 30), errors: results.flatMap(r => r.errors) }
}
