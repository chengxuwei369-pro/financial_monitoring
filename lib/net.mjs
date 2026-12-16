async function read(url, {timeout = 12000, headers = {}, encoding = 'utf-8'} = {}) {
  const response = await fetch(url, {
    headers: {'User-Agent': 'Mozilla/5.0 (compatible; LocalMacroMonitor/1.0)', ...headers},
    signal: AbortSignal.timeout(timeout)
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status}`)
  }
  return new TextDecoder(encoding).decode(await response.arrayBuffer())
}

// Limit cold-start fanout. Live XAU/USD quotes have a separate connection.
const pending = []
let busy = 0
export async function getText(url, options) {
  if (busy >= 8) await new Promise(resolve => pending.push(resolve))
  else busy++
  try { return await read(url, options) }
  finally {
    if (pending.length) pending.shift()()
    else busy--
  }
}
