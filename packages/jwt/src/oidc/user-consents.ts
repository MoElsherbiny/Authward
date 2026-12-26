import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  emitEvent,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { isDocumentId } from './client-documents'
import type { OidcClientIdBody } from './client-schemas'
import type { ClientDocumentRow, ConsentRow, OidcClientRow } from './rows'
import { AUTHORIZATIONS, CLIENT_DOCUMENTS, CLIENTS, CONSENTS, GRANTS } from './schema'
import type { OidcConsent } from './types'

/** The signed-in user's "apps with access" routes. */
export type UserConsentEndpoints = {
  readonly listOidcConsents: Endpoint<
    '/oidc/consents',
    'GET',
    undefined,
    undefined,
    { consents: OidcConsent[] }
  >
  readonly revokeOidcConsent: Endpoint<
    '/oidc/consents/revoke',
    'POST',
    StandardSchemaV1<OidcClientIdBody>,
    undefined,
    { status: boolean }
  >
}

// An app's id may be the URL of its metadata document.
const revokeBody: z.ZodType<OidcClientIdBody, OidcClientIdBody> = z.object({
  clientId: z.string().min(1).max(255),
})

type Named = { readonly name: string; readonly verified: boolean }

/** The user's apps by id. An app whose metadata copy has run out goes by its host. */
async function namesOf(
  ctx: Parameters<typeof requireSession>[0],
  ids: readonly string[],
): Promise<Map<string, Named>> {
  const { store } = ctx.context
  const where = [{ field: 'clientId', value: ids, operator: 'in' as const }]
  const clients = await store.findMany<OidcClientRow>(CLIENTS, { where })
  const documents = await store.findMany<ClientDocumentRow>(CLIENT_DOCUMENTS, { where })
  const urls = ids.filter(isDocumentId)
  return new Map<string, Named>([
    ...urls.map((id) => [id, { name: new URL(id).host, verified: false }] as const),
    ...documents.map((row) => [row.clientId, { name: row.name, verified: false }] as const),
    ...clients.map(
      (row) => [row.clientId, { name: row.name, verified: row.origin === 'server' }] as const,
    ),
  ])
}

/** One entry per app, however many APIs the user let it call. */
function byApp(rows: readonly ConsentRow[], names: ReadonlyMap<string, Named>): OidcConsent[] {
  const apps = new Map<string, OidcConsent>()
  for (const row of rows) {
    const client = names.get(row.clientId)
    if (!client) continue
    const known = apps.get(row.clientId)
    const first = known && known.grantedAt < row.createdAt ? known.grantedAt : row.createdAt
    apps.set(row.clientId, {
      clientId: row.clientId,
      clientName: client.name,
      scopes: [...new Set([...(known?.scopes ?? []), ...row.scopes])],
      resources: [...(known?.resources ?? []), ...(row.resource ? [row.resource] : [])],
      verified: client.verified,
      grantedAt: first,
    })
  }
  return [...apps.values()]
}

/** List the apps the user let in, and take that back: the app's tokens stop working at once. */
export function userConsentEndpoints(): UserConsentEndpoints {
  return {
    /** Lists the apps the user has granted access to. */
    listOidcConsents: createEndpoint(
      '/oidc/consents',
      { method: 'GET' },
      async (ctx): Promise<{ consents: OidcConsent[] }> => {
        const { user } = await requireSession(ctx)
        ctx.setHeader('cache-control', 'no-store')
        const rows = await ctx.context.store.findMany<ConsentRow>(CONSENTS, {
          where: [{ field: 'userId', value: user.id }],
          limit: 500,
        })
        const ids = [...new Set(rows.map((row) => row.clientId))]
        return { consents: ids.length > 0 ? byApp(rows, await namesOf(ctx, ids)) : [] }
      },
    ),
    /** Takes back an app's access and revokes its tokens. */
    revokeOidcConsent: createEndpoint(
      '/oidc/consents/revoke',
      { method: 'POST', blockImpersonation: true, body: revokeBody },
      async (ctx): Promise<{ status: boolean }> => {
        const { user } = await requireSession(ctx)
        const { store } = ctx.context
        const mine = [
          { field: 'userId', value: user.id },
          { field: 'clientId', value: ctx.body.clientId },
        ]
        const removed = await store.deleteMany(CONSENTS, mine)
        // Codes and open requests go too, or one could give the access straight back.
        await store.deleteMany(AUTHORIZATIONS, mine)
        await store.updateMany(GRANTS, mine, { status: 'revoked' })
        if (removed === 0)
          throw new AuthwardError('NOT_FOUND', { message: 'This app has no access.' })
        await emitEvent(ctx, {
          type: 'oidc.consent-revoked',
          userId: user.id,
          detail: { clientId: ctx.body.clientId },
        })
        return { status: true }
      },
    ),
  }
}
