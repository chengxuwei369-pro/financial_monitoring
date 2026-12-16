import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchNews } from '../lib/news.mjs'

const now = Date.parse('2026-12-14T12:00:00Z')
const sina = rows => JSON.stringify({ result: { data: { feed: { list: rows.map(([time, title, id], index) =>
  ({ id: id ?? 900 + index, create_time: '2026-12-14 ' + time, rich_text: title })) } } } })
const jin10 = rows => 'var newest = ' + JSON.stringify(rows.map(([time, content], index) => ({
  id: '2026121419000' + index, time: '2026-12-14 ' + time, data: { content }
}))) + ';'
const rss = (title, link = 'https://www.chinanews.com.cn/gj/2026/12-14/12345678.shtml', date = 'Mon, 14 Dec 2026 19:40:00 +0800') =>
  `<rss><channel><item><title><![CDATA[${title}]]></title><link>${link}</link>
   <description>正文无需转载</description><pubDate>${date}</pubDate></item></channel></rss>`

function feeds({ sinaRows = [], flashes = [], world, finance } = {}) {
  return async url => {
    if (url.includes('sina.com.cn')) return sina(sinaRows)
    if (url.includes('jin10.com')) return jin10(flashes)
    if (url.endsWith('world.xml')) return world || rss('国际体育赛事')
    if (url.endsWith('finance.xml')) return finance || rss('国内消费数据')
    throw Error('Unknown source')
  }
}

test('按北京时间解析快讯，按发布时刻排序，关联风险路径并链接对应原文', async () => {
  const { items, errors } = await fetchNews(feeds({
    sinaRows: [['19:47:12', '【美国核心 CPI 同比上涨 2.5%】更多数据。'], ['18:10:00', '【快讯】俄乌举行新一轮和谈']],
    flashes: [['19:53:02', '<b>现货黄金</b>回落至前收附近。更多内容']],
    world: rss('伊朗公布霍尔木兹海峡通航安排')
  }), now)
  assert.deepEqual(errors, [])
  assert.deepEqual(items.map(i => i.kind), ['gold', 'macro', 'geo', 'geo'])
  assert.ok(items.every(i => i.category === 'news'))
  assert.equal(items[0].title, '现货黄金回落至前收附近')
  assert.equal(items[0].time, '2026-12-14T11:53:02.000Z')
  assert.equal(items[0].url, 'https://flash.jin10.com/detail/20261214190000')
  assert.equal(items[1].level, 'high')
  assert.equal(items[1].url, 'https://wap.cj.sina.cn/pc/7x24/900')
  assert.equal(items[2].time, '2026-12-14T11:40:00.000Z')
  assert.equal(items[2].tag, '中东局势')
  assert.match(items[2].summary, /航道/)
  assert.equal(items[3].tag, '地缘风险')
})

test('忽略天气、商业推广、非现货报价、缺乏风险事件的地名及未来时间', async () => {
  const { items } = await fetchNews(feeds({
    sinaRows: [
      ['19:05:02', '中东部地区遭强冷空气袭击'], ['19:05:03', '伊朗举办文化节'],
      ['19:05:04', '现货黄金直播课程'], ['19:05:05', '纽约期金与黄金 ETF 齐涨'],
      ['19:05:06', '国际黄金期货上涨'], ['20:02:03', '美联储宣布降息']
    ],
    flashes: [['19:09:32', 'International spot gold rose today.']],
    world: rss('中东发生冲突', 'https://untrusted.example/123.shtml')
  }), now)
  assert.deepEqual(items, [])
})

test('跨源重复标题及同一制裁报道合并，保留相反方向和不同数值的消息', async () => {
  const read = feeds({
    sinaRows: [
      ['19:00:00', '美国核心PCE月率 -0.1%'], ['19:04:00', '美国核心PCE月率 0.1%'],
      ['19:10:00', '欧盟就网络攻击对伊朗实施制裁'], ['19:15:00', '欧盟取消对伊朗网络攻击相关制裁']
    ],
    flashes: [['19:02:00', '美国核心 PCE 月率 -0.1%。'], ['19:11:00', '欧盟因网络攻击制裁伊朗相关人员']]
  })
  const { items } = await fetchNews(read, now)
  assert.equal(items.length, 4)
  assert.equal(items[0].source, '新浪财经')
  assert.equal(items[1].source, '金十数据')
  assert.equal(new Set(items.map(i => i.id)).size, 4)
  assert.deepEqual(items, (await fetchNews(read, now + 60000)).items)
})

test('独立央行频道补充较早的储备更新，并区分黄金市场现货报道', async () => {
  const defaults = feeds({ sinaRows: [['19:48:00', '今日国际金价回落']] })
  const { items } = await fetchNews(async url => url.includes('tag_id=7')
    ? sina([['17:06:15', '某国央行买入一批国产黄金', 880]]) : defaults(url), now)
  assert.deepEqual(items.map(i => i.tag), ['黄金动态', '央行储备'])
})

test('单源断线、异常脚本与过期 RSS 分别报告，其他来源正常工作', async () => {
  const { items, errors } = await fetchNews(async url => {
    if (url.includes('jin10.com')) return 'var newest = []; throw new Error("untrusted");'
    if (url.includes('sina.com.cn')) throw Error('network')
    if (url.endsWith('world.xml')) return rss('加沙达成停火协议', undefined, 'Fri, 11 Dec 2026 18:00:00 +0800')
    return rss('美联储公布利率决议')
  }, now)
  assert.equal(items.length, 1)
  assert.equal(items[0].tag, '央行政策')
  assert.equal(errors.length, 4)
  assert.ok(errors.some(error => error.includes('更新可能滞后')))
})
