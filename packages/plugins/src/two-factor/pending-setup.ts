import { type AuthContext, seal, unseal } from '@authward/core'
import type { TwoFactorRow } from './types'

const PURPOSE = 'two-factor-pending'
/** How long a started change waits for its first code, in milliseconds. */
const WAIT = 3_600_000

/** A new authenticator and its backup codes, before the first code proves the app has it. */
export interface PendingSetup {
  /** The base32 secret. */
  readonly secret: string
  /** Hashes of the new backup codes. */
  readonly backupCodes: string[]
}

/** Encrypts a pending setup for the user's row. */
export function sealPending(context: AuthContext, setup: PendingSetup): Promise<string> {
  const expiresAt = context.now().getTime() + WAIT
  return seal(context, PURPOSE, JSON.stringify({ ...setup, expiresAt }))
}

/** The setup waiting on this row, or null when there is none or it waited too long. */
export async function openPending(
  context: AuthContext,
  row: TwoFactorRow,
): Promise<PendingSetup | null> {
  const text = row.pendingSetup ? await unseal(context, PURPOSE, row.pendingSetup) : null
  if (!text) return null
  const { secret, backupCodes, expiresAt } = JSON.parse(text) as PendingSetup & {
    expiresAt: number
  }
  return expiresAt > context.now().getTime() ? { secret, backupCodes } : null
}
