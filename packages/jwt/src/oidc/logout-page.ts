const ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? '')

/** The plain "Sign out?" page, for apps that set no `logoutPage`. It needs no script or style. */
export function logoutPage(action: string, request: string, clientName: string | null): Response {
  const from = clientName ? `<p>${escapeHtml(clientName)} asks to sign you out.</p>` : ''
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sign out</title>
<meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body><main><h1>Sign out?</h1>${from}
<form method="post" action="${escapeHtml(action)}">
<input type="hidden" name="logout_request" value="${escapeHtml(request)}">
<button type="submit">Sign out</button></form>
<p>To stay signed in, close this page.</p></main></body></html>`
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // No form-action: browsers would also hold it against the redirect back to the app.
      'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      // The form needs its Origin header, which no-referrer would turn into "null".
      'referrer-policy': 'same-origin',
    },
  })
}
