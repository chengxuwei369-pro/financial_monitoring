import {swissQuote} from './gold.mjs'
import {ageStatus} from '../public/monitor.mjs'

// A single in-flight call for all viewers. A failed or old MCP quote never
// passes as fresh, nor does it block the public fallback on every poll.
export function createQuoteSource(jin10, fallback=swissQuote, clock=Date.now) {
  let retry=0
  return async signal=>{
    if (jin10.enabled && clock()>=retry) {
      try {
        const q=await jin10.quote(AbortSignal.any([signal,AbortSignal.timeout(2400)]))
        if (ageStatus(q,clock())==='fresh' && q.price>0 && Number.isFinite(q.price)) {
          return {ts:q.ts,received:q.received,price:q.price,source:'金十 MCP'}
        }
      } catch {
        signal.throwIfAborted()
      }
      retry=clock()+60000
    }
    signal.throwIfAborted()
    const {ts,received,bid,ask}=await fallback(signal)
    return {ts,received,bid,ask,source:'Swissquote',fallback:jin10.enabled}
  }
}
