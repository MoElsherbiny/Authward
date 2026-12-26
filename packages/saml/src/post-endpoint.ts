import { createHash } from 'node:crypto'
import { createEndpoint, type Endpoint, seal, unseal } from '@authward/core'
import { buildSaml } from './client-factory'
import { samlError } from './errors'
import { connectionByProvider } from './rows'
import { postQuery } from './schemas-flow'
import type { ResolvedSaml } from './settings'

const PURPOSE = 'saml-post'
const SCRIPT = 'document.forms[0].submit()'
const SCRIPT_HASH = createHash('sha256').update(SCRIPT).digest('base64')

/** The sign-in request a browser is about to post. */
export interface PostRequest {
  readonly connectionId: string
  readonly requestId: string
  readonly relay: string
  readonly expiresAt: number
}

/** `GET /saml/post/:providerId`. */
export type SamlPostEndpoint = Endpoint<
  '/saml/post/:providerId',
  'GET',
  undefined,
  typeof postQuery,
  Response
>

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/** A page that posts the fields to the identity provider at once, or after a click. */
function formPage(action: string, fields: Readonly<Record<string, string>>): Response {
  const inputs = Object.entries(fields)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
    )
    .join('')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Signing in</title></head><body><form method="post" action="${escapeHtml(action)}">${inputs}<noscript><button>Continue to sign in</button></noscript></form><script>${SCRIPT}</script></body></html>`
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      // Identity providers may redirect the post to another host of theirs.
      'content-security-policy': `default-src 'none'; script-src 'sha256-${SCRIPT_HASH}'; form-action https:; base-uri 'none'; frame-ancestors 'none'`,
    },
  })
}

/** Seals a sign-in request for the URL of the page that posts it. */
export function sealPostRequest(
  context: Parameters<typeof seal>[0],
  request: PostRequest,
): Promise<string> {
  return seal(context, PURPOSE, JSON.stringify(request))
}

/**
 * Builds `GET /saml/post/:providerId`: the page that sends a sign-in request to an identity
 * provider which only takes it as a form post. `POST /sign-in/saml` answers its URL, so apps
 * handle both bindings the same way.
 */
export function samlPostEndpoint(settings: ResolvedSaml): SamlPostEndpoint {
  return createEndpoint(
    '/saml/post/:providerId',
    { method: 'GET', query: postQuery },
    async (ctx): Promise<Response> => {
      const row = await connectionByProvider(ctx.context, ctx.params.providerId ?? '')
      const json = await unseal(ctx.context, PURPOSE, ctx.query.request)
      const request = json ? (JSON.parse(json) as PostRequest) : null
      const live = request && request.expiresAt > ctx.context.now().getTime()
      if (!row?.enabled || !live || request.connectionId !== row.id)
        throw samlError('SAML_NOT_FOUND')
      const client = buildSaml({ ctx, settings, row, requestId: request.requestId })
      const fields = await client.getAuthorizeMessageAsync(request.relay, {})
      return formPage(row.idpSsoUrl, fields as Record<string, string>)
    },
  )
}
