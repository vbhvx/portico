/** A tiny upstream that echoes what the gateway forwarded. Used by the bundled demo upstream and the tests; credentials are never echoed. */
export async function echoResponse(req: Request, path: string): Promise<Response> {
  const url = new URL(req.url)
  const forwarded: Record<string, string> = {}
  req.headers.forEach((v, k) => { if (!['authorization', 'cookie', 'x-api-key'].includes(k)) forwarded[k] = v })
  const status = /^\/status\/(\d{3})$/.exec(path)
  const slow = /^\/slow\/(\d{1,5})$/.exec(path)
  if (slow) await new Promise((r) => setTimeout(r, Math.min(Number(slow[1]), 10_000)))
  const body = req.method === 'GET' || req.method === 'HEAD' ? null : (await req.text()).slice(0, 2000)
  return Response.json(
    { echo: true, method: req.method, path, query: Object.fromEntries(url.searchParams), headers: forwarded, body, saw_authorization: req.headers.has('authorization') },
    { status: status ? Number(status[1]) : 200 },
  )
}
