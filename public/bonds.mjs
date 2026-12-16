// Use only a fresh intraday observation. Keep the official close separate
// so an asynchronous Treasury refresh can never overwrite a live yield.
export function selectBond(tick, official, now) {
  const age=now-Date.parse(tick?.time)
  if (tick?.intraday && !tick.cached && age>=-1000 && age<=120000) return tick
  if (official) return {...official,fallback:true}
  return tick ? {...tick,cached:true} : null
}
