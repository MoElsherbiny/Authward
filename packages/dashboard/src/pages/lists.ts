import { badge, code, empty, link, pageHead, pager, section, table } from '../components'
import { PAGE } from '../data'
import { ago, clip, formatDate, toDate } from '../format'
import { html, type SafeHtml } from '../html'
import { framed } from '../layout'
import { noticeFor } from '../notices'
import { offsetOf, type View } from '../view'

function userLink(view: View, id: unknown, emails: Map<string, string>): SafeHtml {
  if (typeof id !== 'string') return html`—`
  return html`<a href="${view.base}/users/${encodeURIComponent(id)}">${emails.get(id) ?? 'Removed user'}</a>`
}

/** A list with paging, or a line that names the plugin to add. */
export function listPage(
  view: View,
  input: {
    tab: string
    title: string
    sub: string
    model: string
    plugin: string
    headers: readonly string[]
    rows: readonly (readonly SafeHtml[])[]
    ifEmpty: string
  },
): SafeHtml {
  const offset = offsetOf(view.url)
  const href = (next: number) => link(`${view.base}${input.tab}`, { offset: next })
  const body = view.data.has(input.model)
    ? html`${table(input.headers, input.rows, input.ifEmpty)}${pager({ href, offset, limit: PAGE, shown: input.rows.length })}`
    : empty(`Add the ${input.plugin} plugin to see ${input.title.toLowerCase()} here.`)
  return framed(
    view.frame(input.tab),
    input.title,
    html`${noticeFor(view.url)}${pageHead(input.title, input.sub)}${section(input.title, body)}`,
  )
}

/** For a list the role has no permission for. */
export function refusedPage(view: View, tab: string, title: string): SafeHtml {
  const body = empty('Your role cannot see this list.')
  return framed(view.frame(tab), title, html`${pageHead(title)}${section(title, body)}`)
}

/** Sessions kept only in secondary storage can be read per user, but not listed. */
function unlistedSessions(view: View): SafeHtml {
  const body = html`<div class="empty">Sessions are kept in secondary storage, so they can’t be listed here. Open a <a href="${view.base}/users">user</a> to see and end theirs.</div>`
  return framed(
    view.frame('/sessions'),
    'Sessions',
    html`${pageHead('Sessions')}${section('Sessions', body)}`,
  )
}

/** Every session that has not expired, across users the viewing admin covers. */
export async function sessionsPage(view: View): Promise<SafeHtml> {
  if (!view.data.listsSessions) return unlistedSessions(view)
  const rows = await view.data.sessions(offsetOf(view.url), view.canViewUserSessions)
  const emails = await view.data.emails(rows.map((row) => row.userId))
  return listPage(view, {
    tab: '/sessions',
    title: 'Sessions',
    sub: 'Devices signed in right now. End one from the user’s page.',
    model: 'session',
    plugin: 'core',
    headers: ['User', 'Device', 'IP address', 'Started', 'Expires'],
    rows: rows.map((row) => [
      userLink(view, row.userId, emails),
      html`${clip(row.userAgent, 48)}`,
      html`<span class="mono">${typeof row.ipAddress === 'string' ? row.ipAddress : '—'}</span>`,
      html`<span class="muted">${ago(row.createdAt, view.now)}</span>`,
      html`<span class="muted">${ago(row.expiresAt, view.now)}</span>`,
    ]),
    ifEmpty: 'Nobody is signed in.',
  })
}

/** Every organization with its member count. */
export async function organizationsPage(view: View): Promise<SafeHtml> {
  const rows = await view.data.organizations(offsetOf(view.url))
  const members = await view.data.memberCounts(rows.map((row) => String(row.id)))
  return listPage(view, {
    tab: '/organizations',
    title: 'Organizations',
    sub: 'Teams and companies that use your app.',
    model: 'organization',
    plugin: 'organization',
    headers: ['Name', 'Slug', 'Members', 'Created'],
    rows: rows.map((row) => [
      html`<span class="primary">${String(row.name)}</span>`,
      code(String(row.slug)),
      html`${members.get(String(row.id)) ?? 0}`,
      html`<span class="muted">${formatDate(row.createdAt)}</span>`,
    ]),
    ifEmpty: 'No organizations yet.',
  })
}

function keyStatus(row: Record<string, unknown>, now: Date): SafeHtml {
  const expires = toDate(row.expiresAt)
  if (row.enabled === false) return badge('Disabled')
  if (expires && expires <= now) return badge('Expired', 'warn')
  return badge('Active', 'ok')
}

/** Every API key. Only the safe prefix is shown; the key itself is never stored. */
export async function apiKeysPage(view: View): Promise<SafeHtml> {
  const rows = await view.data.apiKeys(offsetOf(view.url))
  const emails = await view.data.emails(rows.map((row) => row.userId))
  return listPage(view, {
    tab: '/api-keys',
    title: 'API keys',
    sub: 'Keys people made for scripts and servers. Only the first characters are kept in clear.',
    model: 'apiKey',
    plugin: 'apiKey',
    headers: ['Name', 'Key', 'Owner', 'Status', 'Last used'],
    rows: rows.map((row) => [
      html`<span class="primary">${typeof row.name === 'string' ? row.name : 'Unnamed'}</span>`,
      code(`${typeof row.start === 'string' ? row.start : ''}…`),
      userLink(view, row.userId, emails),
      keyStatus(row, view.now),
      html`<span class="muted">${row.lastUsedAt ? ago(row.lastUsedAt, view.now) : 'Never'}</span>`,
    ]),
    ifEmpty: 'No API keys yet.',
  })
}
