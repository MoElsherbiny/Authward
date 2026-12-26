import { type CoreErrorCode, DEFAULT_MESSAGES } from '../../domain/error-codes'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { errorPageQuery } from './schemas'

const DOCS = 'https://authward.buildwithsherbo.com/docs/reference/errors'

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

function messageFor(code: string): string {
  const key = code.toUpperCase()
  return Object.hasOwn(DEFAULT_MESSAGES, key)
    ? DEFAULT_MESSAGES[key as CoreErrorCode]
    : 'Sign-in did not finish.'
}

/**
 * `GET /error`: a plain page for a failed provider sign-in when the app gave no
 * `errorCallbackURL`. It shows the code and links to its docs.
 */
export const errorPage: Endpoint<'/error', 'GET', undefined, typeof errorPageQuery, Response> =
  createEndpoint('/error', { method: 'GET', query: errorPageQuery }, (ctx): Response => {
    const code = /^[a-z_]{1,64}$/.test(ctx.query.error ?? '') ? (ctx.query.error ?? '') : 'unknown'
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign-in error</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1rem;color:#111}code{background:#f3f3f3;padding:.1rem .3rem;border-radius:4px}</style></head><body><h1>Sign-in did not finish</h1><p>${escapeHtml(messageFor(code))}</p><p>Error code: <code>${escapeHtml(code)}</code></p><p><a href="${DOCS}#${escapeHtml(code.replaceAll('_', '-'))}">What this error means</a></p></body></html>`
    return new Response(html, {
      status: 400,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        'x-frame-options': 'DENY',
      },
    })
  })
