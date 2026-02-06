import { newId } from '@/lib/ids'
import { read, tx as run, type Tx } from '@/lib/db'
import { DomainError } from '@/lib/errors'
import { append } from '@/modules/audit'
import { notifyAdmins } from '@/modules/notifications'
import { publishSnapshot } from '@/modules/config/snapshot'

/**
 * Simulated billing: plans, subscriptions, cards and invoices are rows flagged simulated. No payment provider is called
 * and no real card data is accepted or stored (only brand, last four and expiry of a Luhn-valid test number).
 */
export interface PlanRow { id: 'free' | 'team' | 'scale'; name: string; priceCents: number; limits: { max_routes: number; max_clients: number; monthly_requests: number; log_retention_days: number; rate_per_minute: number } }

export async function listPlans(): Promise<PlanRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM plans ORDER BY sort`))
  return rows.map((r) => ({ id: r.id, name: r.name, priceCents: r.price_cents, limits: r.limits }))
}

const PERIOD_DAYS = 30

export async function startSubscription(tx: Tx, workspaceId: string, planId: string, opts: { simulateCard?: boolean } = {}) {
  const plan = await tx.one<any>(`SELECT * FROM plans WHERE id = $1`, [planId])
  if (!plan) throw new DomainError('NOT_FOUND', 'Unknown plan.')
  const end = new Date(Date.now() + PERIOD_DAYS * 86_400_000)
  await tx.query(
    `INSERT INTO subscriptions (id, workspace_id, plan_id, current_period_start, current_period_end) VALUES ($1,$2,$3,now(),$4)
     ON CONFLICT (workspace_id) DO UPDATE SET plan_id = $3, status = 'active', pending_plan_id = NULL, current_period_start = now(), current_period_end = $4`, [newId('sub'), workspaceId, planId, end])
  await tx.query(`UPDATE workspaces SET plan_id = $2 WHERE id = $1`, [workspaceId, planId])
  if (plan.price_cents > 0) {
    if (opts.simulateCard) {
      const has = await tx.one(`SELECT 1 FROM payment_methods WHERE workspace_id = $1`, [workspaceId])
      if (!has) await tx.query(`INSERT INTO payment_methods (id, workspace_id, brand, last4, exp_month, exp_year, is_default) VALUES ($1,$2,'Visa','4242',12,$3,true)`, [newId('pay'), workspaceId, new Date().getUTCFullYear() + 3])
    }
    await issueInvoice(tx, workspaceId, plan, new Date(), end)
  }
}

async function issueInvoice(tx: Tx, workspaceId: string, plan: any, start: Date, end: Date) {
  const n = ((await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM invoices WHERE workspace_id = $1`, [workspaceId]))?.n ?? 0) + 1
  await tx.query(`INSERT INTO invoices (id, workspace_id, number, plan_id, amount_cents, period_start, period_end) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [newId('ivc'), workspaceId, `SIM-${workspaceId.slice(-6).toUpperCase()}-${String(n).padStart(4, '0')}`, plan.id, plan.price_cents, start, end])
}

export interface SubscriptionView {
  plan: PlanRow; status: 'active' | 'canceling' | 'canceled'; pendingPlan: PlanRow | null; periodStart: Date; periodEnd: Date
  usage: { routes: number; clients: number }
}

export async function getSubscription(workspaceId: string): Promise<SubscriptionView> {
  const plans = await listPlans()
  return read(async (tx) => {
    const s = await tx.one<any>(`SELECT * FROM subscriptions WHERE workspace_id = $1`, [workspaceId])
    const routes = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM routes r JOIN environments e ON e.id = r.environment_id WHERE e.workspace_id = $1`, [workspaceId]))?.n ?? 0
    const clients = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM clients r JOIN environments e ON e.id = r.environment_id WHERE e.workspace_id = $1`, [workspaceId]))?.n ?? 0
    return {
      plan: plans.find((p) => p.id === s.plan_id)!, status: s.status, pendingPlan: s.pending_plan_id ? plans.find((p) => p.id === s.pending_plan_id) ?? null : null,
      periodStart: s.current_period_start, periodEnd: s.current_period_end, usage: { routes, clients },
    }
  })
}

export interface Actor { userId: string | null; ip?: string }

async function republishAll(tx: Tx, workspaceId: string, userId: string | null, reason: string) {
  const envs = await tx.rows<{ id: string }>(`SELECT id FROM environments WHERE workspace_id = $1`, [workspaceId])
  for (const e of envs) await publishSnapshot(tx, e.id, { reason, userId })
}

/** Upgrades apply immediately and bill a new simulated period. Downgrades wait for the period end and must fit current usage. */
export async function changePlan(workspaceId: string, planId: string, actor: Actor) {
  return run(async (tx) => {
    const sub = await tx.one<any>(`SELECT * FROM subscriptions WHERE workspace_id = $1 FOR UPDATE`, [workspaceId])
    const target = await tx.one<any>(`SELECT * FROM plans WHERE id = $1`, [planId])
    const current = await tx.one<any>(`SELECT * FROM plans WHERE id = $1`, [sub.plan_id])
    if (!target) throw new DomainError('NOT_FOUND', 'Unknown plan.')
    if (planId === sub.plan_id && sub.status === 'active' && !sub.pending_plan_id) throw new DomainError('CONFLICT', 'You are already on this plan.')
    if (target.price_cents > 0) {
      const card = await tx.one(`SELECT 1 FROM payment_methods WHERE workspace_id = $1`, [workspaceId])
      if (!card) throw new DomainError('VALIDATION', 'Add a payment card (simulated) before choosing a paid plan.', { field: 'card' })
    }
    if (target.sort === undefined) target.sort = 0
    const upgrade = target.price_cents > current.price_cents
    if (upgrade) {
      await startSubscription(tx, workspaceId, planId)
      await republishAll(tx, workspaceId, actor.userId, 'plan changed')
      await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.plan_upgraded', diff: { from: current.id, to: planId, simulated: true }, ip: actor.ip })
      return { effective: 'now' as const }
    }
    if (planId === sub.plan_id) { // resuming a plan scheduled to change
      await tx.query(`UPDATE subscriptions SET pending_plan_id = NULL, status = 'active' WHERE workspace_id = $1`, [workspaceId])
      return { effective: 'now' as const }
    }
    const used = await tx.one<any>(
      `SELECT (SELECT count(*)::int FROM routes r JOIN environments e ON e.id = r.environment_id WHERE e.workspace_id = $1) AS routes,
              (SELECT count(*)::int FROM clients r JOIN environments e ON e.id = r.environment_id WHERE e.workspace_id = $1) AS clients`, [workspaceId])
    if (used.routes > target.limits.max_routes) throw new DomainError('VALIDATION', `${target.name} allows ${target.limits.max_routes} routes and you have ${used.routes}. Remove some first.`)
    if (used.clients > target.limits.max_clients) throw new DomainError('VALIDATION', `${target.name} allows ${target.limits.max_clients} clients and you have ${used.clients}. Remove some first.`)
    await tx.query(`UPDATE subscriptions SET pending_plan_id = $2, status = 'active' WHERE workspace_id = $1`, [workspaceId, planId])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.plan_downgrade_scheduled', diff: { from: current.id, to: planId, at: sub.current_period_end, simulated: true }, ip: actor.ip })
    return { effective: 'period_end' as const }
  })
}

export async function cancelSubscription(workspaceId: string, actor: Actor) {
  await run(async (tx) => {
    const sub = await tx.one<any>(`SELECT * FROM subscriptions WHERE workspace_id = $1 FOR UPDATE`, [workspaceId])
    if (sub.plan_id === 'free') throw new DomainError('CONFLICT', 'The Free plan has nothing to cancel.')
    await tx.query(`UPDATE subscriptions SET status = 'canceling', pending_plan_id = 'free' WHERE workspace_id = $1`, [workspaceId])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.canceled_at_period_end', ip: actor.ip })
  })
}

export async function resumeSubscription(workspaceId: string, actor: Actor) {
  await run(async (tx) => {
    const sub = await tx.one<any>(`SELECT * FROM subscriptions WHERE workspace_id = $1 FOR UPDATE`, [workspaceId])
    if (sub.status !== 'canceling' && !sub.pending_plan_id) throw new DomainError('CONFLICT', 'Nothing is scheduled to change.')
    await tx.query(`UPDATE subscriptions SET status = 'active', pending_plan_id = NULL WHERE workspace_id = $1`, [workspaceId])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.resumed', ip: actor.ip })
  })
}

/** Applies scheduled downgrades/cancellations and renews paid plans whose simulated period ended. Run by the worker. */
export async function renewDueSubscriptions(): Promise<number> {
  const due = await read((tx) => tx.rows<{ workspace_id: string }>(`SELECT workspace_id FROM subscriptions WHERE current_period_end <= now()`))
  let n = 0
  for (const d of due) {
    await run(async (tx) => {
      const sub = await tx.one<any>(`SELECT * FROM subscriptions WHERE workspace_id = $1 AND current_period_end <= now() FOR UPDATE`, [d.workspace_id])
      if (!sub) return
      const nextPlan = sub.pending_plan_id ?? sub.plan_id
      const changed = nextPlan !== sub.plan_id
      await startSubscription(tx, d.workspace_id, nextPlan)
      if (changed) {
        await republishAll(tx, d.workspace_id, null, 'plan changed at period end')
        await notifyAdmins(tx, d.workspace_id, { kind: 'billing', title: `Plan changed to ${nextPlan}`, body: 'The scheduled plan change took effect.', dedupeKey: `plan:${nextPlan}:${sub.current_period_end}` })
      }
      await append(tx, { workspaceId: d.workspace_id, action: changed ? 'billing.plan_changed_at_period_end' : 'billing.renewed', diff: { plan: nextPlan, simulated: true } })
      n++
    })
  }
  return n
}

// ------------------------------------------------------------------ cards and invoices

const luhn = (num: string) => {
  let sum = 0
  num.split('').reverse().forEach((d, i) => { let x = Number(d); if (i % 2 === 1) { x *= 2; if (x > 9) x -= 9 } sum += x })
  return sum % 10 === 0
}
const brandOf = (n: string) => (n.startsWith('4') ? 'Visa' : /^5[1-5]/.test(n) ? 'Mastercard' : /^3[47]/.test(n) ? 'Amex' : 'Card')

export interface CardRow { id: string; brand: string; last4: string; expMonth: number; expYear: number; isDefault: boolean }

export async function listCards(workspaceId: string): Promise<CardRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM payment_methods WHERE workspace_id = $1 ORDER BY is_default DESC, created_at`, [workspaceId]))
  return rows.map((r) => ({ id: r.id, brand: r.brand, last4: r.last4, expMonth: r.exp_month, expYear: r.exp_year, isDefault: r.is_default }))
}

/** The full number is validated and then discarded; only brand, last four and expiry are stored. */
export async function addCard(workspaceId: string, input: { number: string; expMonth: number; expYear: number }, actor: Actor) {
  const num = input.number.replace(/[\s-]/g, '')
  if (!/^\d{13,19}$/.test(num) || !luhn(num)) throw new DomainError('VALIDATION', 'Enter a valid test card number, for example 4242 4242 4242 4242.', { field: 'number' })
  const now = new Date()
  if (!(input.expMonth >= 1 && input.expMonth <= 12) || input.expYear < now.getUTCFullYear() || (input.expYear === now.getUTCFullYear() && input.expMonth < now.getUTCMonth() + 1)) {
    throw new DomainError('VALIDATION', 'That expiry date has passed.', { field: 'expiry' })
  }
  await run(async (tx) => {
    const first = !(await tx.one(`SELECT 1 FROM payment_methods WHERE workspace_id = $1`, [workspaceId]))
    await tx.query(`INSERT INTO payment_methods (id, workspace_id, brand, last4, exp_month, exp_year, is_default) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [newId('pay'), workspaceId, brandOf(num), num.slice(-4), input.expMonth, input.expYear, first])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.card_added', diff: { last4: num.slice(-4), simulated: true }, ip: actor.ip })
  })
}

export async function setDefaultCard(workspaceId: string, cardId: string, actor: Actor) {
  await run(async (tx) => {
    const ok = await tx.one(`SELECT 1 FROM payment_methods WHERE id = $1 AND workspace_id = $2`, [cardId, workspaceId])
    if (!ok) throw new DomainError('NOT_FOUND', 'Card not found.')
    await tx.query(`UPDATE payment_methods SET is_default = (id = $2) WHERE workspace_id = $1`, [workspaceId, cardId])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.card_default_changed', ip: actor.ip })
  })
}

export async function removeCard(workspaceId: string, cardId: string, actor: Actor) {
  await run(async (tx) => {
    const sub = await tx.one<any>(`SELECT plan_id FROM subscriptions WHERE workspace_id = $1`, [workspaceId])
    const count = (await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM payment_methods WHERE workspace_id = $1`, [workspaceId]))?.n ?? 0
    if (sub.plan_id !== 'free' && count <= 1) throw new DomainError('CONFLICT', 'A paid plan needs a card on file. Add another or move to Free first.')
    const r = await tx.query(`DELETE FROM payment_methods WHERE id = $1 AND workspace_id = $2 RETURNING is_default`, [cardId, workspaceId])
    if (!r.rowCount) throw new DomainError('NOT_FOUND', 'Card not found.')
    if (r.rows[0].is_default) await tx.query(`UPDATE payment_methods SET is_default = true WHERE id = (SELECT id FROM payment_methods WHERE workspace_id = $1 ORDER BY created_at LIMIT 1)`, [workspaceId])
    await append(tx, { workspaceId, actorUserId: actor.userId, action: 'billing.card_removed', ip: actor.ip })
  })
}

export interface InvoiceRow { id: string; number: string; planId: string; amountCents: number; status: string; periodStart: Date; periodEnd: Date; createdAt: Date }

export async function listInvoices(workspaceId: string): Promise<InvoiceRow[]> {
  const rows = await read((tx) => tx.rows(`SELECT * FROM invoices WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 50`, [workspaceId]))
  return rows.map((r) => ({ id: r.id, number: r.number, planId: r.plan_id, amountCents: r.amount_cents, status: r.status, periodStart: r.period_start, periodEnd: r.period_end, createdAt: r.created_at }))
}
