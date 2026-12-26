import {
  type AfterHookContext,
  type AuthPlugin,
  clientIpOf,
  getUserAgent,
  type HookContext,
  type HookInputOverride,
  normalizeEmail,
  type SignInGate,
} from '@authward/core'
import { markActive } from './activity'
import {
  type PendingConsent,
  settleSignUpConsent,
  signUpConsent,
  storeSignUpConsent,
} from './consent'
import { eraseAudit, isAnonymized, privacyUserDeletion } from './erase'
import { PRIVACY_ERROR_CODES } from './errors'
import { privacySchema } from './schema'
import { type PrivacyServerEndpoints, privacyServerEndpoints } from './server-endpoints'
import { resolvePrivacy } from './settings'
import type { PrivacyOptions, ResolvedPrivacy } from './types'
import { type PrivacyUserEndpoints, privacyUserEndpoints } from './user-endpoints'

/** Every privacy endpoint. */
export type PrivacyEndpoints = PrivacyUserEndpoints & PrivacyServerEndpoints

const CREATED_TTL_MS = 60_000
const MAX_CREATED_TRACKED = 1000

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Blocks anonymized users from ever signing back in or being impersonated. */
const anonymizedGate: SignInGate = {
  assess(attempt) {
    if (isAnonymized(attempt.user)) return { action: 'block', reason: 'anonymized' }
    return undefined
  },
  mayHoldSession: (user) => !isAnonymized(user),
}

/**
 * Removes `pendingConsent` from every body and, on sign-up paths, validates `consent` against
 * required purposes and stores accepted consents in request-scoped state until the user exists.
 */
function consentHook(settings: ResolvedPrivacy, pending: WeakMap<Headers, PendingConsent>) {
  return (ctx: HookContext): HookInputOverride | undefined => {
    const body = isRecord(ctx.body) ? ctx.body : null
    const hasPending = body !== null && 'pendingConsent' in body
    const clean = hasPending
      ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'pendingConsent'))
      : body
    if (!(settings.consentPaths.has(ctx.path) && ctx.method === 'POST'))
      return hasPending ? { body: clean } : undefined
    const accepted = signUpConsent(settings, clean?.consent)
    if (accepted.length > 0) {
      pending.set(ctx.headers, {
        answers: accepted,
        ipAddress: clientIpOf(ctx),
        userAgent: getUserAgent(ctx.headers),
      })
    }
    if (!clean) return undefined
    const { consent: _consent, ...rest } = clean
    return { body: rest }
  }
}

async function signUpUserId(ctx: AfterHookContext): Promise<string | null> {
  if (!isRecord(ctx.body)) return null
  if (typeof ctx.body.email === 'string') {
    const user = await ctx.context.store.findOne<{ id: string }>('user', [
      { field: 'email', value: normalizeEmail(ctx.body.email) },
    ])
    return user?.id ?? null
  }
  if (typeof ctx.body.username === 'string' && ctx.context.schema.user?.fields.username) {
    const user = await ctx.context.store.findOne<{ id: string }>('user', [
      { field: 'username', value: ctx.body.username.trim().toLowerCase() },
    ])
    return user?.id ?? null
  }
  return null
}

/** What `privacy` adds to the user, and what sign-up also takes. */
export type PrivacyFields = {
  readonly user: { lastActiveAt: Date | null }
  /** The purposes the person agreed to on the sign-up form. */
  readonly input: { consent?: readonly string[] }
}

/**
 * Tools for privacy law requests (GDPR, UK GDPR, CCPA): consent records with versions,
 * a full data export, erasure or anonymization, and retention jobs that delete expired
 * sessions, codes and, if you choose, inactive accounts.
 * @example
 * plugins: [privacy({ consents: { terms: { version: '2026-12', required: true } } })]
 */
export function privacy(options: PrivacyOptions = {}): AuthPlugin<PrivacyEndpoints, PrivacyFields> {
  const settings = resolvePrivacy(options)
  const pending = new WeakMap<Headers, PendingConsent>()
  const createdUsers = new Map<string, number>()

  const rememberCreated = (userId: string): void => {
    const now = Date.now()
    if (createdUsers.size >= MAX_CREATED_TRACKED) {
      for (const [id, at] of createdUsers) if (now - at > CREATED_TTL_MS) createdUsers.delete(id)
    }
    createdUsers.set(userId, now)
  }

  return {
    id: 'privacy',
    // Listed first, it would erase a user's audit rows and the log would then write a new one.
    runsAfter: ['audit-log'],
    schema: privacySchema,
    $ERROR_CODES: PRIVACY_ERROR_CODES,
    endpoints: { ...privacyUserEndpoints(settings), ...privacyServerEndpoints(settings) },
    signIn: anonymizedGate,
    hooks: {
      before: [{ matcher: () => true, handler: consentHook(settings, pending) }],
      after: [
        {
          matcher: (ctx) => settings.consentPaths.has(ctx.path) && ctx.method === 'POST',
          async handler(ctx) {
            const accepted = pending.get(ctx.headers)
            if (!accepted) return undefined
            pending.delete(ctx.headers)
            const result = ctx.result as { user?: { id?: unknown } | null } | null
            const directId = typeof result?.user?.id === 'string' ? result.user.id : null
            const userId = directId ?? (await signUpUserId(ctx))
            if (!userId) return undefined
            const created = createdUsers.delete(userId)
            if (!directId && !created) return undefined
            await storeSignUpConsent(ctx.context, settings, userId, accepted)
            return undefined
          },
        },
      ],
    },
    rateLimit: [
      { path: '/privacy/export', window: 60, max: 5 },
      { path: '/privacy/consent', window: 60, max: 30 },
    ],
    userDeletion: privacyUserDeletion(settings),
    onSessionExtended: (session, context) => markActive(context, session.userId),
    async onEvent(event, context) {
      if (!context || !event.userId) return
      if (event.type === 'user.created') {
        if (!event.actorId) rememberCreated(event.userId)
        await markActive(context, event.userId)
        await settleSignUpConsent(context, settings, event.userId)
      } else if (event.type === 'sign-in.succeeded') {
        await markActive(context, event.userId)
        await settleSignUpConsent(context, settings, event.userId)
      } else if (event.type === 'user.deleted') {
        // The deletion cleared the log already; this clears the event about it.
        await eraseAudit(context, settings, event.userId)
      }
    },
  }
}
