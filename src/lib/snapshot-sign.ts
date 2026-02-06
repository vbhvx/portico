import { createHmac, createHash } from 'node:crypto'
import { canonicalJson } from '@/core/canonical'
import { constantTimeEqual } from './keys'
import type { Snapshot } from '@/core/types'

/** Per-environment HMAC key derived from the platform secret, so the secret itself never signs data directly. */
const envKey = (secret: string, environmentId: string) => createHmac('sha256', secret).update(`snapshot:${environmentId}`).digest()

export function signSnapshot(secret: string, environmentId: string, snapshot: Snapshot) {
  const body = canonicalJson(snapshot)
  return {
    checksum: createHash('sha256').update(body).digest('hex'),
    signature: createHmac('sha256', envKey(secret, environmentId)).update(body).digest('hex'),
  }
}

export function verifySnapshot(secret: string, environmentId: string, snapshot: Snapshot, signature: string): boolean {
  const expected = createHmac('sha256', envKey(secret, environmentId)).update(canonicalJson(snapshot)).digest('hex')
  return constantTimeEqual(expected, signature)
}

export interface SnapshotItem {
  environment_id: string
  version: number
  snapshot: Snapshot
  checksum: string
  signature: string
}
