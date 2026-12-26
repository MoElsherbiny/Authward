import {
  AuthwardError,
  authUrl,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  requireSession,
} from '@authward/core'
import { checkAppCallback } from './app-callback'
import { expoError } from './errors'
import { type ExpoFlow, FLOW_TTL, LINK_FLOW_TTL, sealFlow } from './flow-cookie'
import { CHALLENGE, type FlowBody, flowBody, type LinkFlowBody, linkFlowBody } from './schemas'
import type { ResolvedExpo } from './settings'

/** A flow the app starts, sealed so neither the app nor the browser can change it. */
export interface StartedFlow {
  /** For `GET /expo/authorize?flow=`. */
  readonly flow: string
  /** Where an emailed link sends the browser, as its `callbackURL`. */
  readonly finishURL: string
}

/** The routes an app calls before it opens the browser. */
export type ExpoFlowEndpoints = {
  readonly expoFlow: Endpoint<'/expo/flow', 'POST', typeof flowBody, undefined, StartedFlow>
  readonly expoLinkFlow: Endpoint<
    '/expo/link-flow',
    'POST',
    typeof linkFlowBody,
    undefined,
    StartedFlow
  >
}

async function start(
  ctx: EndpointContext<FlowBody | LinkFlowBody>,
  settings: ResolvedExpo,
  extra: Partial<ExpoFlow>,
  lifetime: number,
): Promise<StartedFlow> {
  ctx.setHeader('cache-control', 'no-store')
  if (!CHALLENGE.test(ctx.body.challenge)) throw expoError('EXPO_INVALID_CHALLENGE')
  const flow = await sealFlow(ctx, {
    ...extra,
    callback: checkAppCallback(ctx, settings, ctx.body.callback),
    challenge: ctx.body.challenge,
    expiresAt: ctx.context.now().getTime() + lifetime * 1000,
  })
  return { flow, finishURL: authUrl(ctx, '/expo/finish', { flow }) }
}

/** Builds the routes an app calls before it opens the browser. */
export function expoFlowEndpoints(settings: ResolvedExpo): ExpoFlowEndpoints {
  return {
    /** Starts an SSO sign-in by email, or the return path of an emailed sign-in link. */
    expoFlow: createEndpoint(
      '/expo/flow',
      { method: 'POST', body: flowBody },
      (ctx): Promise<StartedFlow> => {
        const { ssoEmail } = ctx.body
        return ssoEmail
          ? start(ctx, settings, { ssoEmail }, FLOW_TTL)
          : start(ctx, settings, { named: true }, LINK_FLOW_TTL)
      },
    ),
    /**
     * Starts linking a provider to the signed-in app user. The flow carries the user, so the
     * browser needs no session, and nothing is linked until the app redeems the result.
     */
    expoLinkFlow: createEndpoint(
      '/expo/link-flow',
      { method: 'POST', stepUp: true, body: linkFlowBody },
      async (ctx): Promise<StartedFlow> => {
        const { user } = await requireSession(ctx)
        if (!ctx.context.resolved.accountLinking.enabled)
          throw new AuthwardError('FEATURE_DISABLED')
        const { provider } = ctx.body
        if (!ctx.context.resolved.socialProviders.has(provider))
          throw new AuthwardError('PROVIDER_NOT_FOUND')
        return start(ctx, settings, { link: { provider, userId: user.id } }, FLOW_TTL)
      },
    ),
  }
}
