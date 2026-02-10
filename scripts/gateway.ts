import { loadEnvFile } from 'node:process'
import { existsSync } from 'node:fs'
import { buildGateway } from '../src/gateway'
import { listenAdmin, listenGateway } from '../src/gateway/server'
import { httpControlPlane, startSync } from '../src/gateway/sync'

/** Data plane process. Configuration comes only from the environment; it never connects to the database. */
for (const f of ['.env.local', '.env']) if (existsSync(f)) { loadEnvFile(f); break }

const need = (k: string) => { const v = process.env[k]; if (!v || v.length < 16) { console.error(`${k} is required`); process.exit(1) } return v }
const port = Number(process.env.GATEWAY_PORT ?? 8080)
const adminPort = Number(process.env.GATEWAY_ADMIN_PORT ?? 8081)
const control = process.env.CONTROL_PLANE_URL ?? 'http://localhost:3000'
const cp = httpControlPlane(control, need('GATEWAY_NODE_SECRET'))

const g = buildGateway({
  snapshotSigningSecret: need('SNAPSHOT_SIGNING_SECRET'),
  keyPepper: need('KEY_PEPPER'),
  allowPrivateUpstreams: process.env.ALLOW_PRIVATE_UPSTREAMS === 'true',
  sink: cp.ingest,
})
g.emitter.start()
const sync = startSync(g.state, cp, { id: g.nodeId, name: `gw-${process.pid}` }, () => g.emitter.dropped)
const pub = await listenGateway(g.gw, port)
const admin = await listenAdmin(g.gw, g.state, g.emitter, adminPort)
console.log(JSON.stringify({ msg: 'portico gateway listening', port, adminPort, control }))

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  // Readiness flips first, then in-flight requests drain for up to 30 s.
  admin.close()
  pub.close()
  await Promise.race([new Promise((r) => pub.once('close', r)), new Promise((r) => setTimeout(r, 30_000))])
  await sync.stop()
  await g.emitter.stop()
  await g.pool.close()
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
