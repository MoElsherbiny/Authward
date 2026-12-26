import { randomString } from '@authward/core'
import { initials } from './format'
import { type Admin, allows } from './guard'
import { html, SafeHtml } from './html'
import { STYLES } from './styles'

/** One section of the dashboard, and the permission it needs. */
export interface Tab {
  readonly path: string
  readonly label: string
  readonly permission: string
}

/** The dashboard's sections, in tab order. */
export const TABS: readonly Tab[] = [
  { path: '', label: 'Overview', permission: 'user:list' },
  { path: '/users', label: 'Users', permission: 'user:list' },
  { path: '/sessions', label: 'Sessions', permission: 'session:list' },
  { path: '/organizations', label: 'Organizations', permission: 'organization:list' },
  { path: '/connections', label: 'SSO', permission: 'sso:list' },
  { path: '/api-keys', label: 'API keys', permission: 'api-key:list' },
  { path: '/webhooks', label: 'Webhooks', permission: 'webhook:list' },
  { path: '/audit-log', label: 'Audit log', permission: 'audit-log:read' },
]

/** Everything a page needs to draw the frame around its content. */
export interface Frame {
  readonly base: string
  readonly title: string
  readonly admin: Admin
  /** The active tab's path, such as `/users`. */
  readonly tab: string
}

const LOGO = html`<svg class="logo" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2 3.5 5.5v6.2c0 5 3.6 9.4 8.5 10.3 4.9-.9 8.5-5.3 8.5-10.3V5.5L12 2Zm-1.2 13.9-3.6-3.6 1.4-1.4 2.2 2.2 5-5 1.4 1.4-6.4 6.4Z"/></svg>`

/** Hidden form-token input for a dashboard form. */
export function tokenField(admin: Admin): SafeHtml {
  return html`<input type="hidden" name="token" value="${admin.formToken}">`
}

function topBar(frame: Frame, here: string): SafeHtml {
  const { admin, base } = frame
  return html`<header class="top"><div class="bar">
<a class="crumbs" href="${base}">${LOGO}<span>${frame.title}</span></a>
<span class="crumbs"><span class="sep" aria-hidden="true">/</span><span class="here">${here}</span></span>
<span class="grow"></span>
<div class="who"><span class="email">${admin.email}</span>
<span class="avatar" title="${admin.name}">${initials(admin.name)}</span>
<form class="inline" method="post" action="${base}/actions/sign-out">${tokenField(admin)}
<button class="btn" type="submit">Sign out</button></form></div></div>
<nav class="tabs" aria-label="Dashboard">${TABS.filter((tab) => allows(admin, tab.permission)).map(
    (tab) =>
      html`<a class="tab" href="${base}${tab.path}"${tab.path === frame.tab ? html` aria-current="page"` : ''}>${tab.label}</a>`,
  )}</nav></header>`
}

/** A whole dashboard page: top bar, tabs and the page content. */
export function framed(frame: Frame, heading: string, body: SafeHtml): SafeHtml {
  return html`${topBar(frame, heading)}<main>${body}</main>`
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
}

/**
 * An HTML answer with a strict policy: no scripts at all, styles only from the one sheet
 * in the page, forms only to this site, and the page can never be framed.
 */
export function page(
  title: string,
  body: SafeHtml,
  init: { status?: number; cookies?: readonly string[] } = {},
): Response {
  const nonce = randomString(24)
  const document = html`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><style nonce="${nonce}">${new SafeHtml(STYLES)}</style></head>
<body>${body}</body></html>`
  const headers = new Headers({ ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8' })
  headers.set(
    'content-security-policy',
    `default-src 'none'; style-src 'nonce-${nonce}'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  )
  for (const cookie of init.cookies ?? []) headers.append('set-cookie', cookie)
  return new Response(document.value, { status: init.status ?? 200, headers })
}

/** A redirect after a form post, carrying any cookies Authward set. */
export function seeOther(location: string, cookies: readonly string[] = []): Response {
  const headers = new Headers({ ...SECURITY_HEADERS, location })
  for (const cookie of cookies) headers.append('set-cookie', cookie)
  return new Response(null, { status: 303, headers })
}
