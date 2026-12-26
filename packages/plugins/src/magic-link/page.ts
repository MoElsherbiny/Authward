const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/**
 * The origins of the callback URLs. The answer to the form redirects to one of them, and
 * browsers check `form-action` for that redirect too.
 */
function redirectOrigins(fields: Readonly<Record<string, string>>): string {
  const absolute = Object.entries(fields).filter(
    ([name, value]) => name !== 'token' && /^https?:\/\//.test(value),
  )
  return [...new Set(absolute.map(([, value]) => ` ${new URL(value).origin}`))].join('')
}

/**
 * The page shown when a link is opened in a browser other than the one that asked for it.
 * Signing in needs a press, so mail scanners that open links don't use them up, and a link
 * sent to someone else can't sign them in without their say.
 */
export function approvalPage(action: string, fields: Readonly<Record<string, string>>): Response {
  const inputs = Object.entries(fields)
    .map(
      ([name, value]) =>
        `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
    )
    .join('')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirm sign-in</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;color:#111}button{font:inherit;padding:.6rem 1.2rem;border-radius:8px;border:0;background:#111;color:#fff;cursor:pointer}</style></head><body><h1>Sign in on this device?</h1><p>This link was asked for on another device or browser. Sign in here only if you asked for it.</p><form method="post" action="${escapeHtml(action)}">${inputs}<button type="submit">Sign in here</button></form></body></html>`
  return new Response(html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self'${redirectOrigins(fields)}; frame-ancestors 'none'`,
      'x-frame-options': 'DENY',
      'referrer-policy': 'same-origin',
    },
  })
}
