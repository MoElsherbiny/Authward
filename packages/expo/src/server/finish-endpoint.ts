import {
  authUrl,
  checkCallbackURL,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  hashToken,
  issueToken,
  type Redirect,
  withQuery,
} from '@authward/core'
import {
  clearFlow,
  type ExpoFlow,
  FLOW_TTL,
  heldSession,
  openFlow,
  pendingSignIn,
  readFlow,
  saveFlow,
} from './flow-cookie'
import { finishQuery } from './schemas'
import type { ResolvedExpo } from './settings'

/** The token purpose of a sign-in's one-time code, kept apart from every other kind of link. */
export const CODE_PURPOSE = 'expo-code'
/** The token purpose of a linking flow's one-time code. */
export const LINK_CODE_PURPOSE = 'expo-link-code'

/** `GET /expo/finish`. */
export type ExpoFinishEndpoint = Endpoint<
  '/expo/finish',
  'GET',
  undefined,
  typeof finishQuery,
  Redirect
>

/** Only short lower-case codes reach the app, so nothing else from the query is reflected. */
const safeCode = (code: string): string =>
  /^[a-z0-9_-]{1,64}$/.test(code) ? code : 'sign_in_failed'

/** Ends the flow on the app link. Flows that outlive the app name their challenge. */
function toApp(ctx: EndpointContext, flow: ExpoFlow, query: Record<string, string>): Redirect {
  clearFlow(ctx)
  const named = flow.named ? { state: flow.challenge } : {}
  return ctx.redirect(withQuery(flow.callback, { ...query, ...named }))
}

/** Sends a two-factor sign-in to the web page that shows the second step, keeping the flow. */
async function twoFactorStep(
  ctx: EndpointContext,
  settings: ResolvedExpo,
  flow: ExpoFlow,
  methods: readonly string[],
): Promise<Redirect> {
  // Throws for a page outside the trusted origins, so the flow never redirects off-site.
  const page = settings.twoFactorPage ? checkCallbackURL(ctx, settings.twoFactorPage) : undefined
  if (!page) return toApp(ctx, flow, { error: 'two_factor_required' })
  const expiresAt = ctx.context.now().getTime() + FLOW_TTL * 1000
  await saveFlow(ctx, { ...flow, expiresAt, pending: pendingSignIn(ctx) })
  const next = authUrl(ctx, '/expo/finish')
  const [challenge = 'totp', ...others] = methods.map(safeCode)
  const all = [challenge, ...others].join(',')
  return ctx.redirect(withQuery(page, { challenge, methods: all, next }))
}

/** Trades the held session for a one-time code, and ends that session. */
async function handOver(ctx: EndpointContext, settings: ResolvedExpo, flow: ExpoFlow) {
  const token = await heldSession(ctx, flow)
  const session = token ? await ctx.context.sessions.findByToken(token) : null
  if (!session) return toApp(ctx, flow, { error: 'no_session' })
  // Plugins may keep facts about the browser's session, such as the company it signed in with.
  const from = encodeURIComponent(session.id)
  const subject = `${flow.challenge}:${from}:${session.userId}`
  const code = await issueToken(ctx.context, CODE_PURPOSE, subject, settings.codeExpiresIn)
  await ctx.context.sessions.revoke(session)
  return toApp(ctx, flow, { code })
}

/** Hands the provider's proof to the app, with a code that only the asking user can redeem. */
async function handProof(
  ctx: EndpointContext,
  settings: ResolvedExpo,
  flow: ExpoFlow,
  proof: string,
) {
  if (!flow.link) return toApp(ctx, flow, { error: 'sign_in_failed' })
  const subject = `${flow.challenge}:${await hashToken(proof)}:${flow.link.userId}`
  const code = await issueToken(ctx.context, LINK_CODE_PURPOSE, subject, settings.codeExpiresIn)
  return toApp(ctx, flow, { code, proof })
}

/**
 * Builds `GET /expo/finish`, where the provider's callback or an emailed link lands in the
 * browser. It reads the flow, issues a one-time code bound to the app's PKCE challenge and
 * sends it to the app link. The browser is never signed in by it: the only session that comes
 * out of this is the one the app redeems with its verifier.
 */
export function expoFinishEndpoint(settings: ResolvedExpo): ExpoFinishEndpoint {
  return createEndpoint(
    '/expo/finish',
    { method: 'GET', blockImpersonation: true, query: finishQuery },
    async (ctx): Promise<Redirect> => {
      ctx.setHeader('cache-control', 'no-store')
      ctx.setHeader('referrer-policy', 'no-referrer')
      const flow = ctx.query.flow ? await openFlow(ctx, ctx.query.flow) : await readFlow(ctx)
      if (!flow) return ctx.redirect(authUrl(ctx, '/error', { error: 'expo_flow_expired' }))
      const { challenge, error, proof } = ctx.query
      if (challenge) {
        const others = (ctx.query.methods ?? '').split(',').filter((m) => m && m !== challenge)
        return twoFactorStep(ctx, settings, flow, [challenge, ...others.slice(0, 8)])
      }
      if (error) return toApp(ctx, flow, { error: safeCode(error.toLowerCase()) })
      if (proof) return handProof(ctx, settings, flow, proof)
      return handOver(ctx, settings, flow)
    },
  )
}
