import {getText} from './net.mjs'

const endpoint='https://api-ddc-wscn.awtmt.com/market/real?prod_code=US2YR.OTC,US10YR.OTC&fields=prod_name,prod_code,preclose_px,update_time,last_px,px_change'
export function parseBonds(raw,now=Date.now()) {
  const {code,data}=JSON.parse(raw)
  const metrics=[],errors=[]
  for (const years of [2,10]) {
    const symbol='US'+years+'YR.OTC'
    const row=data?.snapshot?.[symbol]
    const field=name=>row?.[data.fields.indexOf(name)]
    const value=field('last_px'),prevClose=field('preclose_px'),ts=field('update_time')
    if (code!==20000 || field('prod_code')!==symbol || field('prod_name')!=='美国'+years+'年期国债收益率' ||
        !Number.isSafeInteger(ts) || ts<1e9 || ts*1000>now+1000 ||
        ![value,prevClose].every(x=>Number.isFinite(x)&&x>0&&x<50)) {
      errors.push(years+' 年美债盘中报价暂不可用')
      continue
    }
    metrics.push({id:'us'+years+'y',label:years+' 年美债收益率',unit:'%',intraday:true,
      value,prevClose,change:+((value-prevClose)*100).toFixed(2),time:new Date(ts*1000).toISOString(),
      note:'名义收益率，每 30 秒检查。日变化相对同源昨收 '+prevClose.toFixed(3)+'%。1 bp 等于 0.01 个百分点。行情可能延迟。',
      source:'华尔街见闻 · '+symbol,url:endpoint})
  }
  return {metrics,errors}
}
export async function fetchBonds(){
  try {
    return parseBonds(await getText(endpoint,{headers:{Referer:'https://wallstreetcn.com/'},timeout:7500}))
  } catch {
    return {metrics:[],errors:['美债盘中报价暂不可用']}
  }
}
