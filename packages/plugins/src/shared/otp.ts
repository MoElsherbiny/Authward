import {
  type AuthContext,
  keyedHash,
  type ModelDefinition,
  timingSafeEqual,
  utf8ToBytes,
} from '@authward/core'
import { randomDigits } from './codes'

/** A stored one-time code row. `attempts` is added to `verification` by {@link otpSchema}. */
interface OtpRow {
  readonly id: string
  readonly identifier: string
  readonly valueHash: string
  readonly expiresAt: Date
  readonly attempts?: number | null
}

/** Adds an attempt counter to the `verification` table. */
export const otpSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  verification: { fields: { attempts: { type: 'number', required: false, returned: false } } },
}

const identifierOf = (purpose: string, subject: string): string => `${purpose}:${subject}`

/**
 * Stores a new numeric code for one purpose and subject, atomically replacing any earlier one.
 * Only a keyed hash is kept, so a database leak doesn't leak live codes.
 * @returns the code to send
 */
export async function issueOtp(
  context: AuthContext,
  purpose: string,
  subject: string,
  options: { readonly length: number; readonly expiresIn: number },
): Promise<string> {
  const code = randomDigits(options.length)
  const identifier = identifierOf(purpose, subject)
  const valueHash = await keyedHash(context, purpose, `${subject}:${code}`)
  const expiresAt = new Date(context.now().getTime() + options.expiresIn * 1000)
  await context.store.transaction(async (tx) => {
    await tx.deleteMany('verification', [{ field: 'identifier', value: identifier }])
    await tx.create('verification', { identifier, valueHash, expiresAt, attempts: 0 })
  })
  return code
}

/** A checked code. A right one is still stored: call `use` to spend it. */
export type OtpCheck =
  | { readonly result: 'ok'; readonly use: () => Promise<boolean> }
  | { readonly result: 'invalid' | 'locked' }

/**
 * Checks a code without using it up, for a step that can still fail for another reason, such
 * as a password that is too weak. Each try is counted before the code is compared, in one
 * atomic step, so parallel guesses can't share a try. The last wrong try deletes every matching
 * row. A right code gives its try back, so fixing the password doesn't lock it.
 */
export async function checkOtp(
  context: AuthContext,
  purpose: string,
  subject: string,
  code: string,
  maxAttempts: number,
): Promise<OtpCheck> {
  const { store } = context
  const where = [{ field: 'identifier', value: identifierOf(purpose, subject) }]
  const [row] = await store.findMany<OtpRow & Record<string, unknown>>('verification', {
    where,
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 1,
  })
  if (!row || row.expiresAt.getTime() <= context.now().getTime()) return { result: 'invalid' }
  const byId = [{ field: 'id', value: row.id }]
  const free = [...byId, { field: 'attempts', operator: 'lt' as const, value: maxAttempts }]
  const lock = async (): Promise<OtpCheck> => {
    await store.deleteMany('verification', where)
    return { result: 'locked' }
  }
  if ((await store.increment('verification', free, 'attempts', 1)) === 0) return lock()
  const wanted = await keyedHash(context, purpose, `${subject}:${code.trim()}`)
  if (timingSafeEqual(utf8ToBytes(wanted), utf8ToBytes(row.valueHash))) {
    await store.increment('verification', byId, 'attempts', -1)
    return {
      result: 'ok',
      use: async () => {
        const claimed = (await store.deleteMany('verification', byId)) > 0
        if (claimed) await store.deleteMany('verification', where)
        return claimed
      },
    }
  }
  return (row.attempts ?? 0) + 1 >= maxAttempts ? lock() : { result: 'invalid' }
}
