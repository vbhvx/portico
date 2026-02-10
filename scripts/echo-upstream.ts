import http from 'node:http'
import { echoResponse } from '../src/lib/echo'

/** Standalone echo upstream for local experiments: `npm run echo` (default port 9090). */
const port = Number(process.env.ECHO_PORT ?? 9090)
http.createServer(async (nreq, nres) => {
  const chunks: Buffer[] = []
  for await (const c of nreq) chunks.push(c as Buffer)
  const method = nreq.method ?? 'GET'
  const req = new Request(`http://localhost:${port}${nreq.url}`, { method, headers: nreq.headers as any, body: method === 'GET' || method === 'HEAD' ? undefined : Buffer.concat(chunks) })
  const res = await echoResponse(req, new URL(req.url).pathname)
  nres.writeHead(res.status, { 'content-type': 'application/json' })
  nres.end(await res.text())
}).listen(port, () => console.log(`echo upstream on :${port}`))
