import { code, empty, link, pageHead, pager, section, table } from '../components'
import { PAGE } from '../data'
import { formatDate } from '../format'
import { html, type SafeHtml } from '../html'
import { framed, tokenField } from '../layout'
import { noticeFor } from '../notices'
import { offsetOf, textOf, type View } from '../view'

function filterForm(view: View, type: string | undefined, userId: string | undefined): SafeHtml {
  return html`<form class="row" method="get" action="${view.base}/audit-log">
<div class="field"><label for="type">Event</label><input id="type" name="type" value="${type ?? ''}" placeholder="user.banned" maxlength="100"></div>
<div class="field"><label for="user">User id</label><input id="user" name="userId" value="${userId ?? ''}" maxlength="255"></div>
<button class="btn" type="submit">Filter</button></form>`
}

/** Checks the log's signatures, and downloads every event the filter matches. */
function tools(view: View, type: string | undefined, userId: string | undefined): SafeHtml {
  return html`<span class="row"><form class="inline" method="post" action="${view.base}/actions/verify-log">${tokenField(view.admin)}<button class="btn" type="submit">Verify</button></form><form class="inline" method="post" action="${view.base}/actions/export-audit-log">${tokenField(view.admin)}<input type="hidden" name="type" value="${type ?? ''}"><input type="hidden" name="userId" value="${userId ?? ''}"><button class="btn" type="submit">Export CSV</button></form></span>`
}

/** The audit log: what happened, to whom, by whom, from where and when. */
export async function auditPage(view: View): Promise<SafeHtml> {
  const type = textOf(view.url, 'type', 100)
  const userId = textOf(view.url, 'userId')
  const offset = offsetOf(view.url)
  const rows = await view.data.auditEvents(offset, { type, userId })
  const emails = await view.data.emails(rows.flatMap((row) => [row.userId, row.actorId]))
  const who = (id: unknown) =>
    typeof id === 'string'
      ? html`<a href="${link(`${view.base}/audit-log`, { userId: id })}">${emails.get(id) ?? id}</a>`
      : html`—`
  const cells = rows.map((row) => [
    code(String(row.type)),
    who(row.userId),
    row.actorId && row.actorId !== row.userId ? who(row.actorId) : html`—`,
    html`<span class="mono">${typeof row.ipAddress === 'string' ? row.ipAddress : '—'}</span>`,
    html`<span class="muted">${formatDate(row.createdAt)}</span>`,
  ])
  const href = (next: number) => link(`${view.base}/audit-log`, { type, userId, offset: next })
  const body = view.data.has('auditEvent')
    ? html`${table(['Event', 'User', 'By admin', 'IP address', 'When'], cells, 'No events match.')}${pager({ href, offset, limit: PAGE, shown: rows.length })}`
    : empty('Add the auditLog plugin to keep a record of every sign-in and admin action.')
  return framed(
    view.frame('/audit-log'),
    'Audit log',
    html`${noticeFor(view.url)}${pageHead('Audit log', 'Every sign-in, change and admin action.', filterForm(view, type, userId))}${section('Events', body, view.data.has('auditEvent') ? tools(view, type, userId) : undefined)}`,
  )
}
