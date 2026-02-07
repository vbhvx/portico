import { buttonClass } from '@/components/ui/button'
import { enabledProviders, type OAuthProvider } from '@/modules/identity/oauth'
import { cn } from '@/lib/utils'

const LABEL: Record<OAuthProvider, string> = { google: 'Google', github: 'GitHub' }

/** Both buttons always show. A provider without credentials on this deployment is disabled and says so. */
export function OAuthButtons({ next, verb = 'Continue' }: { next?: string; verb?: string }) {
  const on = enabledProviders()
  return (
    <div className="mt-6">
      <div className="grid grid-cols-2 gap-2">
        {(['google', 'github'] as const).map((p) => on.includes(p)
          ? <a key={p} href={`/api/auth/oauth/${p}/start${next ? `?next=${encodeURIComponent(next)}` : ''}`} className={buttonClass('secondary', 'md', 'w-full')}>{verb} with {LABEL[p]}</a>
          : <span key={p} aria-disabled="true" className={cn(buttonClass('secondary', 'md', 'w-full'), 'pointer-events-none opacity-50')}>{LABEL[p]}</span>)}
      </div>
      {on.length < 2 && <p className="mt-2 text-xs text-muted">{on.length === 0 ? 'Google and GitHub sign-in are not configured on this deployment.' : 'One provider is not configured on this deployment.'}</p>}
    </div>
  )
}
