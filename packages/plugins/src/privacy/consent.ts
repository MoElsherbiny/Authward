import { type AuthContext, AuthwardError, type User } from '@authward/core'
import type { ConsentRecord, ConsentState, ConsentSummary, ResolvedPrivacy } from './types'

const MODEL = 'consent'

/** One answer about to be stored. */
export interface ConsentAnswer {
  readonly purpose: string
  readonly granted: boolean
}

/** Where the answer came from, for the record. */
export interface ConsentSource {
  readonly ipAddress: string | null
  readonly userAgent: string | null
}

/** Refuses a purpose that isn't configured. */
export function checkPurpose(settings: ResolvedPrivacy, purpose: string): string {
  // `hasOwn`, because every object also inherits names such as `constructor`.
  const entry = Object.hasOwn(settings.consents, purpose) ? settings.consents[purpose] : undefined
  if (!entry)
    throw new AuthwardError('UNKNOWN_CONSENT', {
      status: 400,
      message: `"${purpose.slice(0, 64)}" is not something users can agree to here.`,
    })
  return entry.version
}

type ConsentRow = ConsentRecord & Record<string, unknown>

/** Latest row for one `(userId, purpose)` with a deterministic `id` tie-breaker on same timestamp. */
async function latestForPurpose(
  context: AuthContext,
  userId: string,
  purpose: string,
): Promise<ConsentRow | undefined> {
  const scope = [
    { field: 'userId', value: userId },
    { field: 'purpose', value: purpose },
  ]
  const [newest] = await context.store.findMany<ConsentRow>(MODEL, {
    where: scope,
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 1,
  })
  if (!newest) return undefined
  const [winner] = await context.store.findMany<ConsentRow>(MODEL, {
    where: [...scope, { field: 'createdAt', value: newest.createdAt }],
    sortBy: { field: 'id', direction: 'desc' },
    limit: 1,
  })
  return winner ?? newest
}

/** Stores answers, each against the current version of its purpose. */
export async function recordConsents(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
  answers: readonly ConsentAnswer[],
  source: ConsentSource,
): Promise<void> {
  for (const answer of answers) {
    const version = checkPurpose(settings, answer.purpose)
    const previous = await latestForPurpose(context, userId, answer.purpose)
    const now = context.now()
    const prevTime = previous ? new Date(previous.createdAt).getTime() : Number.NEGATIVE_INFINITY
    const createdAt = prevTime >= now.getTime() ? new Date(prevTime + 1) : now
    await context.store.create(MODEL, {
      userId,
      version,
      purpose: answer.purpose,
      granted: answer.granted,
      ipAddress: source.ipAddress,
      userAgent: source.userAgent,
      createdAt,
    })
  }
}

/** The latest answer per purpose, and the required purposes still missing a current yes. */
export async function summarise(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
): Promise<ConsentSummary> {
  await settleSignUpConsent(context, settings, userId)
  const entries = Object.entries(settings.consents)
  const latestRows = await Promise.all(
    entries.map(([purpose]) => latestForPurpose(context, userId, purpose)),
  )
  const consents: ConsentState[] = entries.map(([purpose, entry], index) => {
    const latest = latestRows[index]
    return {
      purpose,
      version: latest?.version ?? null,
      granted: latest?.granted ?? false,
      current: latest?.granted === true && latest.version === entry.version,
      at: latest?.createdAt ?? null,
    }
  })
  const missing = consents
    .filter((state) => settings.consents[state.purpose]?.required && !state.current)
    .map((state) => state.purpose)
  return { consents, missing }
}

/** An accepted purpose, with the version the user saw. */
export interface AcceptedConsent {
  readonly purpose: string
  readonly version: string
}

/** Consent given at sign-up, kept in request-scoped state until the user row exists. */
export interface PendingConsent extends ConsentSource {
  readonly answers: readonly AcceptedConsent[]
}

/** The purposes accepted at sign-up, after checking that no required one is missing. */
export function signUpConsent(settings: ResolvedPrivacy, value: unknown): AcceptedConsent[] {
  const given: ReadonlySet<unknown> = new Set(Array.isArray(value) ? value : [])
  const purposes = Object.entries(settings.consents)
  const missing = purposes
    .filter(([purpose, entry]) => entry.required && !given.has(purpose))
    .map(([purpose]) => purpose)
  if (missing.length > 0)
    throw new AuthwardError('CONSENT_REQUIRED', {
      status: 400,
      message: `Sign-up needs agreement to: ${missing.join(', ')}.`,
    })
  return purposes
    .filter(([purpose]) => given.has(purpose))
    .map(([purpose, { version }]) => ({ purpose, version }))
}

function isPending(value: unknown): value is PendingConsent {
  return (
    typeof value === 'object' &&
    value !== null &&
    'answers' in value &&
    Array.isArray((value as { answers?: unknown }).answers)
  )
}

/** Records validated sign-up consent for a newly created user inside a single transaction. */
export async function storeSignUpConsent(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
  pending: PendingConsent,
): Promise<void> {
  const user = await context.store.findOne<User & Record<string, unknown>>('user', [
    { field: 'id', value: userId },
  ])
  if (!user) return
  const { answers, ipAddress, userAgent } = pending
  await context.store.transaction(async (store) => {
    for (const { purpose, version } of answers) {
      checkPurpose(settings, purpose)
      const same = { userId, purpose, version, granted: true, createdAt: user.createdAt }
      const stored = await store.count(
        MODEL,
        Object.entries(same).map(([field, value]) => ({ field, value })),
      )
      if (stored === 0) await store.create(MODEL, { ...same, ipAddress, userAgent })
    }
  })
}

/**
 * Moves any legacy `user.pendingConsent` into the consent table after validating each purpose,
 * then clears the column.
 */
export async function settleSignUpConsent(
  context: AuthContext,
  settings: ResolvedPrivacy,
  userId: string,
): Promise<void> {
  if (Object.keys(settings.consents).length === 0) return
  const where = [{ field: 'id', value: userId }]
  const user = await context.store.findOne<User & Record<string, unknown>>('user', where)
  if (!user || !isPending(user.pendingConsent)) return
  const { answers, ipAddress, userAgent } = user.pendingConsent
  const valid = answers.filter(
    (item): item is AcceptedConsent =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.purpose === 'string' &&
      typeof item.version === 'string' &&
      Object.hasOwn(settings.consents, item.purpose),
  )
  await context.store.transaction(async (store) => {
    for (const { purpose, version } of valid) {
      checkPurpose(settings, purpose)
      const same = { userId, purpose, version, granted: true, createdAt: user.createdAt }
      const stored = await store.count(
        MODEL,
        Object.entries(same).map(([field, value]) => ({ field, value })),
      )
      if (stored === 0)
        await store.create(MODEL, {
          ...same,
          ipAddress: typeof ipAddress === 'string' ? ipAddress : null,
          userAgent: typeof userAgent === 'string' ? userAgent : null,
        })
    }
    await store.updateMany('user', where, { pendingConsent: null })
  })
}
