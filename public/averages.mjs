export const periods = [20,50,200]
const hour=3600000
// Points use the end of each completed hourly bar. Weekends remain gaps.
export function hourlyAverages(points,now) {
  const rows=[]
  const means=periods.map(()=>0)
  for (const [time,price] of points) {
    if (!Number.isSafeInteger(time)||time>now||time<=0||!Number.isFinite(price)||price<=0||
        (rows.length && time<=rows.at(-1)[0])) continue
    const count=rows.length+1
    const ema=periods.map((n,i)=>{
      means[i]+=(price-means[i])*(count<=n?1/count:2/(n+1))
      return count<n ? null:means[i]
    })
    rows.push([time,price,...ema])
  }
  return rows
}

export function hourlyCurrent(rows,now) {
  const end=rows.at(-1)?.[0]
  return end<=now && now-end<hour
}

export function hourlyState(rows,now,failed=false) {
  if (!rows.length) return '还没有完整的小时数据。'
  if (failed || !hourlyCurrent(rows,now)) return '小时数据延迟或休市，仅供查看历史。'
  if (rows.length<200) return '完整小时数据不足 200 根，暂不判断趋势。'
  const [,p,a,b,c]=rows.at(-1)
  if ((Math.max(a,b,c)-Math.min(a,b,c))/p<0.001) return '三条均线靠得很近，方向还不清晰。'
  if (a>b&&b>c) return p>a?'短期均价更高，收盘站在三条线之上。':'短期均价更高，但收盘已低于或触及短线。'
  if (a<b&&b<c) return p<a?'短期均价更低，收盘落在三条线之下。':'短期均价更低，但收盘已回到短线附近或上方。'
  return '短期和长期均线方向不一致，走势仍有分歧。'
}
