import { badge, code, empty, pageHead, section, table } from '../components'
import { formatDate } from '../format'
import { html, type SafeHtml } from '../html'
import { framed } from '../layout'
import type { View } from '../view'

/** Every enterprise sign-in connection, OpenID Connect and SAML, with its organization. */
export async function connectionsPage(view: View): Promise<SafeHtml> {
  const { data } = view
  const [oidc, saml] = await Promise.all([
    data.connections('ssoConnection'),
    data.connections('samlConnection'),
  ])
  const all = [
    ...oidc.map((row) => ({ row, kind: 'OpenID Connect', issuer: row.issuer })),
    ...saml.map((row) => ({ row, kind: 'SAML', issuer: row.idpEntityId })),
  ]
  const names = await data.organizationNames(all.map(({ row }) => row.organizationId))
  const rows = all.map(({ row, kind, issuer }) => [
    html`<span class="primary">${names.get(String(row.organizationId)) ?? 'Removed organization'}</span>`,
    html`${String(row.name)}`,
    html`${kind}`,
    code(String(issuer)),
    row.enabled === false ? badge('Off') : badge('On', 'ok'),
    html`<span class="muted">${formatDate(row.updatedAt)}</span>`,
  ])
  const headers = ['Organization', 'Connection', 'Kind', 'Identity provider', 'Status', 'Changed']
  const body =
    data.has('ssoConnection') || data.has('samlConnection')
      ? table(headers, rows, 'No connections yet.')
      : empty('Add the sso or saml plugin to see enterprise sign-in here.')
  return framed(
    view.frame('/connections'),
    'SSO',
    html`${pageHead('SSO', 'How organizations sign in with their own identity provider.')}${section('Connections', body)}`,
  )
}
