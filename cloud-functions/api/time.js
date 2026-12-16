export function onRequestGet() {
  return Response.json(Date.now(), {
    headers: {'cache-control': 'no-store'}
  })
}
