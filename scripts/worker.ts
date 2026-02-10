import { loadEnvFile } from 'node:process'
import { existsSync } from 'node:fs'
import { closePool } from '../src/lib/db'

/** Background jobs: `tsx scripts/worker.ts` loops once a minute; `--once` runs every job one time and exits. */
for (const f of ['.env.local', '.env']) if (existsSync(f)) { loadEnvFile(f); break }
const { runAllJobs } = await import('../src/modules/jobs')

async function tick() {
  const started = Date.now()
  try { console.log(JSON.stringify({ msg: 'jobs', ms: Date.now() - started, result: await runAllJobs() })) }
  catch (e) { console.error(JSON.stringify({ msg: 'job failure', error: String(e) })) }
}

if (process.argv.includes('--once')) { await tick(); await closePool() }
else {
  await tick()
  const t = setInterval(() => void tick(), 60_000)
  process.on('SIGTERM', async () => { clearInterval(t); await closePool(); process.exit(0) })
  process.on('SIGINT', async () => { clearInterval(t); await closePool(); process.exit(0) })
}
