import { badge, code, pageHead, section, stat, table } from '../components'
import { ago, count } from '../format'
import { allows } from '../guard'
import { html, type SafeHtml } from '../html'
import { framed } from '../layout'
import { noticeFor } from '../notices'
import type { View } from '../view'

const show = (value: number | null): string => (value === null ? '—' : count(value))

/** The first page: totals and the latest audit events. */
export async function overviewPage(view: View): Promise<SafeHtml> {
  const { data, base, now } = view
  const totals = await data.totals(view.admin)
  const readsLog = allows(view.admin, 'audit-log:read')
  const recent = readsLog ? (await data.auditEvents(0, {})).slice(0, 8) : []
  const emails = await data.emails(recent.flatMap((row) => [row.userId, row.actorId]))
  const stats = html`<div class="stats">
${stat('Users', show(totals.users), `${base}/users`)}
${allows(view.admin, 'session:list') ? stat('Active sessions', show(totals.sessions), `${base}/sessions`) : ''}
${allows(view.admin, 'organization:list') ? stat('Organizations', show(totals.organizations), `${base}/organizations`) : ''}
${allows(view.admin, 'api-key:list') ? stat('API keys', show(totals.apiKeys), `${base}/api-keys`) : ''}
${stat('Banned users', show(totals.banned), `${base}/users?filter=banned`)}
</div>`
  const rows = recent.map((row) => [
    code(String(row.type)),
    html`${emails.get(String(row.userId)) ?? '—'}`,
    html`${row.actorId && row.actorId !== row.userId ? (emails.get(String(row.actorId)) ?? 'Removed user') : '—'}`,
    html`<span class="muted">${ago(row.createdAt, now)}</span>`,
  ])
  const activity = data.has('auditEvent')
    ? section(
        'Recent activity',
        table(['Event', 'User', 'By admin', 'When'], rows, 'Nothing has happened yet.'),
        html`<a class="btn" href="${base}/audit-log">View all</a>`,
      )
    : section(
        'Recent activity',
        html`<div class="empty">Add the ${badge('auditLog')} plugin to keep a record of every sign-in and admin action.</div>`,
      )
  return framed(
    view.frame(''),
    'Overview',
    html`${noticeFor(view.url)}${pageHead('Overview', `Signed in as ${view.admin.email}`)}${stats}${readsLog ? activity : ''}`,
  )
}
