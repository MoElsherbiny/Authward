import {
  type AuthContext,
  AuthwardError,
  type BeforeHook,
  type EventListener,
  emitEvent,
  type PluginHook,
  type SignInGate,
} from '@authward/core'
import { impersonationOf } from '../admin/service'
import { orgError } from '../organization/errors'
import { type OrganizationGuard, organizationSettings } from '../organization/registry'
import { eq, findMember, isOwner } from '../organization/service'
import type { Organization } from '../organization/types'
import { SIGN_UP_PATHS } from '../shared/sign-up-paths'
import { ssoError } from './errors'
import { syncMembership } from './membership'
import { emailDomain } from './resolve'
import { domainsOf, findConnection, publicConnection, verifiedOwner } from './rows'
import type { ResolvedSso } from './settings'
import { readSync, savePendingSync, takePendingSync } from './sync-state'

type Row = Record<string, unknown>

const SESSION_MODEL = 'ssoSession'
/** Browsers keep a cookie at most 400 days, so no session outlives its row. */
const KEEP_MS = 400 * 86_400_000
/** Methods that carry on from a session which already passed this gate. */
const CONTINUES = new Set(['one-time-token', 'device-code', 'expo'])
/** How accounts of each kind of connection are named, and where the connection is. */
const CONNECTIONS = [
  ['sso-', 'ssoConnection'],
  ['saml-', 'samlConnection'],
] as const

/** The organization that makes everyone on this email's domain use its own SSO, if any. */
async function ssoOnlyFor(context: AuthContext, email: string): Promise<string | null> {
  const owner = await verifiedOwner(context, emailDomain(email))
  if (!owner) return null
  const organization = await context.store.findOne<Organization & Row>(
    'organization',
    eq({ id: owner.organizationId }),
  )
  return organization?.settings?.requireSso === true ? organization.id : null
}

/** The organization whose connection a sign-in method belongs to, or `null` for other methods. */
async function organizationOf(context: AuthContext, method: string): Promise<string | null> {
  for (const [prefix, model] of CONNECTIONS) {
    if (!method.startsWith(prefix) || !context.schema[model]) continue
    const id = method.slice(prefix.length)
    const row = await context.store.findOne<{ organizationId: string }>(model, eq({ id }))
    if (row) return row.organizationId
  }
  return null
}

async function ownerOf(context: AuthContext, organizationId: string, userId: string) {
  const member = await findMember(context, organizationId, userId)
  return member !== null && isOwner(organizationSettings(context), member.role)
}

/** Remembers that a session came from an organization's own identity provider. */
async function markSession(
  context: AuthContext,
  mark: { sessionId: string; userId: string; organizationId: string },
): Promise<void> {
  await context.store.create(SESSION_MODEL, {
    ...mark,
    expiresAt: new Date(context.now().getTime() + KEEP_MS),
  })
}

/**
 * Keeps people on an SSO-only domain to their organization's identity provider at every
 * sign-in method. Owners may use another way in, so that a broken connection can be fixed;
 * each time leaves an event. Runs SSO membership sync and `sso.sign-in` only on approval.
 */
export function createSsoGate(settings: ResolvedSso): SignInGate {
  return {
    async assess({ user, method, facts }, { context }) {
      if (CONTINUES.has(method)) return undefined
      const organizationId = await ssoOnlyFor(context, user.email)
      if (!organizationId || (await organizationOf(context, method)) === organizationId)
        return undefined
      if (await ownerOf(context, organizationId, user.id)) {
        facts.ssoBypass = organizationId
        return undefined
      }
      return { action: 'block', reason: 'sso-required', error: ssoError('SSO_REQUIRED') }
    },
    onChallenge({ user, method, facts }, { context }) {
      const sync = readSync(facts)
      if (sync) savePendingSync(context, user.id, method, sync)
    },
    async onSuccess({ user, method, facts, session }, ctx) {
      const { context } = ctx
      const organizationId = await organizationOf(context, method)
      if (organizationId)
        await markSession(context, { sessionId: session.id, userId: user.id, organizationId })
      const sync = readSync(facts) ?? takePendingSync(context, user.id, method)
      if (sync) {
        const row = await findConnection(context, sync.connectionId)
        if (row?.enabled) {
          await syncMembership(context, settings, publicConnection(row), user.id, sync.groups)
          await emitEvent(ctx, {
            type: 'sso.sign-in',
            userId: user.id,
            sessionId: session.id,
            detail: {
              organizationId: row.organizationId,
              providerId: row.providerId,
              isNew: sync.isNew,
            },
          })
        }
      }
      if (typeof facts.ssoBypass === 'string')
        await emitEvent(ctx, {
          type: 'sso.bypassed-by-owner',
          userId: user.id,
          sessionId: session.id,
          detail: { organizationId: facts.ssoBypass, method },
        })
    },
  }
}

/** Signing up starts a session without the gate, so it is checked before the account exists. */
export const ssoSignUpGuard: PluginHook<BeforeHook> = {
  matcher: (ctx) => SIGN_UP_PATHS.has(ctx.path),
  handler: async ({ body, context }) => {
    const email = (body as { email?: unknown } | null | undefined)?.email
    if (typeof email === 'string' && (await ssoOnlyFor(context, email.trim())))
      throw ssoError('SSO_REQUIRED')
    return undefined
  },
}

/**
 * Keeps the marks in step with sessions: gone when a session ends, and copied when a session
 * hands itself on, such as to a mobile app or a device.
 */
export const followSessions: EventListener = async (event, context) => {
  if (!context || !event.sessionId) return
  const { type, sessionId } = event
  if (type === 'sign-out' || type === 'session.revoked') {
    await context.store.deleteMany(SESSION_MODEL, eq({ sessionId }))
    return
  }
  const source = event.detail?.sourceSessionId
  if (typeof source !== 'string') return
  const mark = await context.store.findOne<{ userId: string; organizationId: string }>(
    SESSION_MODEL,
    eq({ sessionId: source }),
  )
  if (!mark || mark.userId !== event.userId) return
  if (await context.store.findOne(SESSION_MODEL, eq({ sessionId }))) return
  await markSession(context, {
    sessionId,
    userId: mark.userId,
    organizationId: mark.organizationId,
  })
}

async function hasConnection(context: AuthContext, organizationId: string): Promise<boolean> {
  for (const [, model] of CONNECTIONS)
    if (
      context.schema[model] &&
      (await context.store.count(model, eq({ organizationId, enabled: true })))
    )
      return true
  return false
}

/** The checks SSO adds to organizations with `requireSso`. */
export const ssoOrganizationGuard: OrganizationGuard = {
  /** A session from before SSO was required, or from another method, can't open it. */
  async open(context, { organization, member, session, user }) {
    if (organization.settings?.requireSso !== true) return
    if (isOwner(organizationSettings(context), member.role)) return
    // Guests from other companies have no account at this identity provider.
    const owner = await verifiedOwner(context, emailDomain(user.email))
    if (owner?.organizationId !== organization.id) return
    const where = eq({ sessionId: session.id, organizationId: organization.id })
    if (await context.store.findOne(SESSION_MODEL, where)) return
    if (context.schema.impersonation && (await impersonationOf(context, session.id))) return
    throw orgError('ORGANIZATION_SSO_REQUIRED')
  },
  async change(context, organizationId, next) {
    if (next.requireSso !== true) return
    const verified = (await domainsOf(context, organizationId)).some((row) => row.verifiedAt)
    if (!verified || !(await hasConnection(context, organizationId)))
      throw new AuthwardError('BAD_REQUEST', {
        message: 'Verify a domain and turn on an SSO connection before you require SSO.',
      })
  },
}
