import {
  AuthwardError,
  clientIpOf,
  createEndpoint,
  type Endpoint,
  emitEvent,
  getUserAgent,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { recordConsents, summarise } from './consent'
import { exportUserData } from './export'
import type { ConsentSummary, ResolvedPrivacy, UserDataExport } from './types'

/** Body for `POST /privacy/consent`. */
export interface ConsentBody {
  readonly purpose: string
  readonly granted: boolean
}

const consentBody: StandardSchemaV1<ConsentBody> = z.object({
  purpose: z.string().min(1).max(64),
  granted: z.boolean(),
})

/** The endpoints a signed-in user calls. */
export type PrivacyUserEndpoints = {
  readonly exportMyData: Endpoint<'/privacy/export', 'GET', undefined, undefined, UserDataExport>
  readonly listConsents: Endpoint<'/privacy/consents', 'GET', undefined, undefined, ConsentSummary>
  readonly updateConsent: Endpoint<
    '/privacy/consent',
    'POST',
    typeof consentBody,
    undefined,
    ConsentSummary
  >
}

/** Builds the endpoints for signed-in users. */
export function privacyUserEndpoints(settings: ResolvedPrivacy): PrivacyUserEndpoints {
  return {
    /** `GET /privacy/export`: everything stored about the signed-in user. Needs a recent sign-in. */
    exportMyData: createEndpoint(
      '/privacy/export',
      { method: 'GET', blockImpersonation: true },
      async (ctx): Promise<UserDataExport> => {
        const { user, session } = await requireSession(ctx)
        const age = (ctx.context.now().getTime() - session.createdAt.getTime()) / 1000
        if (age > ctx.context.resolved.session.freshAge)
          throw new AuthwardError('SESSION_NOT_FRESH')
        const data = await exportUserData(ctx.context, settings, user.id)
        if (!data) throw new AuthwardError('UNAUTHORIZED')
        const detail = { by: 'user' }
        await emitEvent(ctx, { type: 'user.data-exported', userId: user.id, detail })
        return data
      },
    ),
    /** `GET /privacy/consents`: the user's answers, and the required ones still missing. */
    listConsents: createEndpoint(
      '/privacy/consents',
      { method: 'GET' },
      async (ctx): Promise<ConsentSummary> => {
        const { user } = await requireSession(ctx)
        return summarise(ctx.context, settings, user.id)
      },
    ),
    /** `POST /privacy/consent`: records a yes or a no to the current version of one purpose. */
    updateConsent: createEndpoint(
      '/privacy/consent',
      { method: 'POST', blockImpersonation: true, body: consentBody },
      async (ctx): Promise<ConsentSummary> => {
        const { user } = await requireSession(ctx)
        const headers = ctx.headers
        await recordConsents(ctx.context, settings, user.id, [ctx.body], {
          ipAddress: clientIpOf(ctx),
          userAgent: getUserAgent(headers),
        })
        return summarise(ctx.context, settings, user.id)
      },
    ),
  }
}
