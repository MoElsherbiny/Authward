import { createEndpoint, type Endpoint } from '@authward/core'
import { buildSaml } from './client-factory'
import { samlError } from './errors'
import { connectionByProvider } from './rows'
import type { ResolvedSaml } from './settings'

/** `GET /saml/metadata/:providerId`. */
export type SamlMetadataEndpoint = Endpoint<
  '/saml/metadata/:providerId',
  'GET',
  undefined,
  undefined,
  Response
>

/**
 * Builds `GET /saml/metadata/:providerId`: this app's service provider metadata for a
 * connection, to upload at the identity provider. It lists the entity id, the assertion
 * consumer and logout URLs, the certificates of this app's signing keys, and that assertions
 * must be signed. It holds nothing secret.
 */
export function samlMetadataEndpoint(settings: ResolvedSaml): SamlMetadataEndpoint {
  return createEndpoint(
    '/saml/metadata/:providerId',
    { method: 'GET' },
    async (ctx): Promise<Response> => {
      const row = await connectionByProvider(ctx.context, ctx.params.providerId ?? '')
      if (!row) throw samlError('SAML_NOT_FOUND')
      const certificates = settings.signingKeys.map((key) => key.certificate)
      const xml = buildSaml({ ctx, settings, row }).generateServiceProviderMetadata(
        null,
        certificates.length > 0 ? certificates : null,
      )
      return new Response(xml, {
        headers: {
          'content-type': 'application/samlmetadata+xml; charset=utf-8',
          'cache-control': 'public, max-age=300',
          'x-content-type-options': 'nosniff',
        },
      })
    },
  )
}
