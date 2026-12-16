// Timings stay in this tab. Only compare timestamps from the same quote source.
function stats(values) {
  if (!values.length) return null
  const sorted=values.slice().sort((a,b)=>a-b)
  const rank=p=>sorted[Math.ceil(p*sorted.length)-1]
  return {median:rank(.5), p95:rank(.95), max:sorted.at(-1)}
}

export class Latency {
  samples=[]
  reset() { this.samples=[] }
  add({source,ts,received,browser,frame}) {
    if (!source || ![ts,received,browser,frame].every(Number.isFinite) || frame<browser) return
    const last=this.samples.at(-1)
    if (last?.source!==source) this.reset()
    else if (ts<last.ts || browser<=last.browser) return
    this.samples.push({source,ts,received,browser,frame})
    if (this.samples.length>60) this.samples.shift()
  }
  summary() {
    const a=this.samples
    return {
      count:a.length,
      cadence:stats(a.slice(1).map((s,i)=>s.browser-a[i].browser)),
      toHost:stats(a.map(s=>s.received-s.ts)),
      toFrame:stats(a.map(s=>s.frame-s.ts)),
      paintWait:stats(a.map(s=>s.frame-s.browser)),
      skew:a.some(s=>s.ts>s.received||s.received>s.browser||s.ts>s.frame)
    }
  }
}
