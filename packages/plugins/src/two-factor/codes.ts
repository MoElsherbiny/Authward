import {
  type AuthContext,
  keyedHash,
  keyedHashes,
  timingSafeEqual,
  utf8ToBytes,
} from '@authward/core'
import { randomDigits, randomIndex } from '../shared/codes'

const BACKUP_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'
export const BACKUP_PURPOSE = 'two-factor-backup-code'

/** A backup code such as `k7rmq-2xv9d`: 50 bits, easy to read aloud. */
function backupCode(): string {
  let out = ''
  for (let i = 0; i < 10; i++) out += BACKUP_ALPHABET[randomIndex(BACKUP_ALPHABET.length)]
  return `${out.slice(0, 5)}-${out.slice(5)}`
}

export const normalise = (code: string): string => code.trim().toLowerCase().replace(/[\s-]/g, '')

/** Makes new backup codes. Returns the codes to show once and the hashes to store. */
export async function newBackupCodes(
  context: AuthContext,
  amount: number,
): Promise<{ codes: string[]; hashes: string[] }> {
  const codes = Array.from({ length: amount }, backupCode)
  const hashes = await Promise.all(
    codes.map((code) => keyedHash(context, BACKUP_PURPOSE, normalise(code))),
  )
  return { codes, hashes }
}

/**
 * Finds a backup code among stored hashes.
 * @returns the hashes left after using it, or null when it doesn't match
 */
export async function useBackupCode(
  context: AuthContext,
  hashes: readonly string[],
  code: string,
): Promise<string[] | null> {
  const wanted = (await keyedHashes(context, BACKUP_PURPOSE, normalise(code))).map(utf8ToBytes)
  let found = -1
  hashes.forEach((hash, index) => {
    const stored = utf8ToBytes(hash)
    if (wanted.some((candidate) => timingSafeEqual(stored, candidate))) found = index
  })
  return found < 0 ? null : hashes.filter((_, index) => index !== found)
}

/** Where a one-time code is sent. Each channel keeps its own code. */
export type CodeChannel = 'email' | 'sms'

const purposeOf = (channel: CodeChannel): string =>
  channel === 'email' ? 'two-factor-otp' : 'two-factor-sms'
const otpIdentifier = (channel: CodeChannel, userId: string): string =>
  `${purposeOf(channel)}:${userId}`

/** Stores a new code for a user and channel, replacing any earlier one. */
export async function issueCode(
  context: AuthContext,
  channel: CodeChannel,
  userId: string,
  length: number,
  expiresIn: number,
): Promise<string> {
  const code = randomDigits(length)
  const identifier = otpIdentifier(channel, userId)
  await context.store.deleteMany('verification', [{ field: 'identifier', value: identifier }])
  await context.store.create('verification', {
    identifier,
    valueHash: await keyedHash(context, purposeOf(channel), `${userId}:${code}`),
    expiresAt: new Date(context.now().getTime() + expiresIn * 1000),
  })
  return code
}

/** Checks and uses up a code sent on one channel. */
export async function useCode(
  context: AuthContext,
  channel: CodeChannel,
  userId: string,
  code: string,
): Promise<boolean> {
  const identifier = otpIdentifier(channel, userId)
  const row = await context.store.findOne<{ valueHash: string; expiresAt: Date }>('verification', [
    { field: 'identifier', value: identifier },
  ])
  if (!row || row.expiresAt.getTime() <= context.now().getTime()) return false
  const given = await keyedHash(context, purposeOf(channel), `${userId}:${code.trim()}`)
  if (!timingSafeEqual(utf8ToBytes(given), utf8ToBytes(row.valueHash))) return false
  const where = [{ field: 'identifier', value: identifier }]
  return (await context.store.deleteMany('verification', where)) > 0
}
