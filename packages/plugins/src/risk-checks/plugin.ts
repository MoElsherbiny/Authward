import type {
  AfterHookContext,
  AuthPlugin,
  CookieContext,
  EndpointContext,
  SignInAttempt,
} from '@authward/core'
import { clientIpOf } from '@authward/core'
import { SIGN_UP_PATHS } from '../shared/sign-up-paths'
import { knownDeviceHash, rememberDevice } from './device'
import { clearFailures, forget, readHistory, record } from './history'
import { riskEventSchema } from './schema'
import { scoreRisk } from './score'
import { resolveRiskChecks } from './settings'
import type { GeoPoint, ResolvedRiskChecks, RiskAssessment, RiskChecksOptions } from './types'

type Caller = Pick<EndpointContext, 'context' | 'headers' | 'request'>

const geoOf = (settings: ResolvedRiskChecks, ctx: Caller, ip: string | null) =>
  settings.geo({ headers: ctx.headers, request: ctx.request, ipAddress: ip })

async function reputation(settings: ResolvedRiskChecks, ip: string | null): Promise<number> {
  if (!ip || !settings.ipReputation) return 0
  const value = await settings.ipReputation(ip)
  return Number.isFinite(value) ? value : 0
}

/** Scores one sign-in attempt against the user's history. */
export async function assessAttempt(
  settings: ResolvedRiskChecks,
  attempt: SignInAttempt,
  ctx: EndpointContext,
): Promise<RiskAssessment> {
  const { context } = ctx
  const history = await readHistory(context, settings, attempt.user.id)
  const device = await knownDeviceHash(ctx)
  return scoreRisk(
    {
      hasHistory: history.hasHistory,
      knownDevice:
        attempt.facts.trustedDevice === true || (device !== null && history.devices.has(device)),
      geo: await geoOf(settings, ctx, attempt.ipAddress),
      knownCountries: history.countries,
      last: history.last,
      now: context.now(),
      failures: history.failures,
      ipReputation: await reputation(settings, attempt.ipAddress),
    },
    settings,
  )
}

const rowGeo = (geo: GeoPoint | null) => ({
  country: geo?.country ?? null,
  latitude: geo?.latitude ?? null,
  longitude: geo?.longitude ?? null,
})

/** Adds a sign-in to the user's history and marks the browser it came from. */
async function recordSuccess(
  settings: ResolvedRiskChecks,
  ctx: Caller & CookieContext,
  userId: string,
): Promise<void> {
  const ipAddress = clientIpOf(ctx)
  await record(ctx.context, settings, {
    userId,
    kind: 'success',
    deviceHash: await rememberDevice(ctx),
    ipAddress,
    ...rowGeo(await geoOf(settings, ctx, ipAddress)),
  })
}

/**
 * Email sign-up starts a session without a sign-in, so it is recorded here. Users made by an
 * admin or a directory are not: their first sign-in comes from a device nobody has seen, and
 * having no history yet lets it through.
 */
async function recordSignUp(settings: ResolvedRiskChecks, ctx: AfterHookContext): Promise<void> {
  const result = ctx.result as { user?: { id: string } | null; signedIn?: boolean } | null
  if (!result?.user || result.signedIn !== true) return
  const setHeader = (name: string, value: string): void => ctx.responseHeaders.append(name, value)
  await recordSuccess(settings, { ...ctx, setHeader }, result.user.id)
}

/**
 * Scores every sign-in from 0 to 100: a new browser, a new country, impossible travel,
 * recent failed passwords and, if you add one, IP reputation. Low scores sign in, middle
 * scores need a second check (from `twoFactor`), high scores are blocked. Location comes
 * from the location Cloudflare adds to a request on Workers (`request.cf`) by default; nothing is paid for or sent anywhere.
 * @example
 * plugins: [twoFactor({ otp: { sendCode } }), riskChecks({ thresholds: { challenge: 30, block: 80 } })]
 */
export function riskChecks(options: RiskChecksOptions = {}): AuthPlugin {
  const settings = resolveRiskChecks(options)
  return {
    id: 'risk-checks',
    schema: riskEventSchema,
    signIn: {
      async assess(attempt, ctx) {
        const assessment = await assessAttempt(settings, attempt, ctx)
        attempt.facts.riskScore = assessment.score
        attempt.facts.riskSignals = assessment.signals
        if (assessment.geo?.country) attempt.facts.country = assessment.geo.country
        if (assessment.action === 'allow') return undefined
        if (assessment.action === 'block')
          await settings.onBlock?.({ user: attempt.user, assessment })
        return { action: assessment.action, reason: 'risk' }
      },
      async onSuccess(success, ctx) {
        await recordSuccess(settings, ctx, success.user.id)
        await clearFailures(ctx.context, success.user.id)
      },
    },
    hooks: {
      after: [
        {
          matcher: (ctx) => SIGN_UP_PATHS.has(ctx.path) && ctx.method === 'POST',
          async handler(ctx) {
            await recordSignUp(settings, ctx).catch((error: unknown) =>
              ctx.context.logger.error('riskChecks could not record a sign-up.', error),
            )
            return undefined
          },
        },
      ],
    },
    init(context) {
      if (context.resolved.plugins.some((plugin) => plugin.signIn?.challengesAnyone)) return
      context.logger.warn(
        'riskChecks can only block users who have no second factor: no plugin can send them a code. Add twoFactor with otp.sendCode.',
      )
    },
    async onEvent(event, context) {
      if (!context || !event.userId) return
      if (event.type === 'user.deleted') return forget(context, event.userId)
      if (event.type !== 'sign-in.failed') return
      await record(context, settings, {
        userId: event.userId,
        kind: 'failure',
        deviceHash: null,
        ipAddress: event.ipAddress,
        ...rowGeo(null),
      })
    },
  }
}
