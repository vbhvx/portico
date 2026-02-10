'use client'
import { useState } from 'react'
import { Button } from './button'

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false)
  return (
    <Button type="button" variant="secondary" size="sm" onClick={async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1800) } catch { setDone(false) } }}>
      {done ? 'Copied' : label}
    </Button>
  )
}
