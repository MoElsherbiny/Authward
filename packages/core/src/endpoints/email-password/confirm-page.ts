import type { EmailLinkAction } from './email-link'

const TEXT: Readonly<Record<EmailLinkAction, { title: string; body: string; button: string }>> = {
  'verify-email': {
    title: 'Verify your email address?',
    body: 'Confirm only if you just signed up. If you did not, close this page.',
    button: 'Verify email',
  },
  'change-email': {
    title: 'Use this email address?',
    body: 'Your account will move to this address. If you did not ask for this, close this page.',
    button: 'Use this address',
  },
  'confirm-email-change': {
    title: 'Change your email address?',
    body: 'Someone signed in to your account asked to move it to another address. If it was not you, close this page and change your password.',
    button: 'Allow the change',
  },
  'delete-user': {
    title: 'Delete your account?',
    body: 'This removes your account. If you did not ask for this, close this page.',
    button: 'Delete account',
  },
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const STYLE =
  'body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#111;background:#fff}button{font:inherit;padding:.6rem 1.2rem;border-radius:8px;border:0;background:#111;color:#fff;cursor:pointer}'

/**
 * The page that asks before an emailed link does anything. It has no scripts, and the button
 * posts the same token, so a scanner that only opens links changes nothing.
 */
export function confirmPage(
  action: EmailLinkAction,
  target: string,
  fields: Readonly<Record<string, string>>,
): Response {
  const { title, body, button } = TEXT[action]
  const inputs = Object.entries(fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join('')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${STYLE}</style></head><body><main><h1>${title}</h1><p>${body}</p><form method="post" action="${escapeHtml(target)}">${inputs}<button type="submit">${button}</button></form></main></body></html>`
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // No form-action: browsers apply it to the redirect after the post, which may go to the
      // app on another origin. Nothing on the page comes from the request unescaped.
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      // The post must carry an Origin header, which `no-referrer` would turn into `null`.
      'referrer-policy': 'same-origin',
    },
  })
}
