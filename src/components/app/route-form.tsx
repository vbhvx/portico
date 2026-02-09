import { Check, Input, Select } from '@/components/ui/form'
import { METHODS } from '@/modules/config/schemas'
import type { RouteRow } from '@/modules/config/routes'
import type { UpstreamRow } from '@/modules/config/upstreams'

/** Fields shared by "new route" and "edit route". Rendered inside the caller's ActionForm. */
export function RouteFields({ route, upstreams }: { route?: Partial<RouteRow>; upstreams: UpstreamRow[] }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Name" name="name" defaultValue={route?.name} required placeholder="orders-read" />
        <Select label="Upstream" name="upstream_id" defaultValue={route?.upstreamId} options={upstreams.map((u) => ({ value: u.id, label: u.name }))} />
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_14rem]">
        <Input label="Path pattern" name="path_pattern" defaultValue={route?.pathPattern} required placeholder="/v1/orders/*" hint="Literal segments, {param}, and a trailing * for everything below." className="mono" />
        <Input label="Host (optional)" name="host" defaultValue={route?.host ?? ''} placeholder="any host" />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Methods</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {METHODS.map((m) => <label key={m} className="flex items-center gap-2 text-sm"><input type="checkbox" name="methods" value={m} defaultChecked={(route?.methods ?? ['GET']).includes(m)} className="accent-[var(--signal)]" /><span className="mono">{m}</span></label>)}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Strip prefix (optional)" name="strip_prefix" defaultValue={route?.stripPrefix ?? ''} placeholder="/v1" hint="Removed from the path before forwarding." className="mono" />
        <Input label="Required scopes" name="required_scopes" defaultValue={route?.requiredScopes?.join(' ') ?? ''} placeholder="orders:read" hint="Separate with spaces or commas. The client needs all of them." className="mono" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Input label="Timeout (ms)" name="timeout_ms" type="number" min={100} max={60000} defaultValue={route?.timeoutMs ?? 5000} />
        <Input label="Max body (KB)" name="max_body_kb" type="number" min={0} max={16384} defaultValue={Math.round((route?.maxBodyBytes ?? 1048576) / 1024)} />
        <Select label="Credentials" name="auth_mode" defaultValue={route?.authMode ?? 'either'} options={[{ value: 'either', label: 'Key or token' }, { value: 'key', label: 'API key only' }, { value: 'token', label: 'Access token only' }, { value: 'none', label: 'None (public)' }]} />
      </div>
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        <Check name="enabled" label="Enabled" defaultChecked={route?.enabled ?? true} />
        <Check name="forward_auth" label="Forward the Authorization header to the upstream" defaultChecked={route?.forwardAuth ?? false} />
      </div>
    </>
  )
}

/** Turns the route form's fields into the API shape. */
export function routeFromForm(fd: FormData) {
  const str = (k: string) => String(fd.get(k) ?? '').trim()
  return {
    name: str('name'),
    upstream_id: str('upstream_id'),
    host: str('host') || null,
    path_pattern: str('path_pattern'),
    methods: fd.getAll('methods').map(String),
    strip_prefix: str('strip_prefix') || null,
    timeout_ms: Number(str('timeout_ms') || 5000),
    required_scopes: str('required_scopes').split(/[\s,]+/).filter(Boolean),
    auth_mode: str('auth_mode') || 'either',
    forward_auth: fd.get('forward_auth') === 'on',
    max_body_bytes: Math.round(Number(str('max_body_kb') || 1024) * 1024),
    enabled: fd.get('enabled') === 'on',
  }
}
