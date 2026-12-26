import { empty, pageHead, section, table } from '../components'
import { ago, clip, formatDate } from '../format'
import { allows } from '../guard'
import { html, type SafeHtml } from '../html'
import { framed, tokenField } from '../layout'
import { noticeFor } from '../notices'
import type { View } from '../view'
import { type ListedUser, userBadges } from './users'

type Detail = ListedUser & { banReason: string | null; banExpires: string | null }
type Session = {
  id: string
  ipAddress?: string | null
  userAgent?: string | null
  createdAt: string
  expiresAt: string
}

/** Ban lengths offered in the form, in seconds. `0` means until lifted. */
export const BAN_LENGTHS: readonly (readonly [number, string])[] = [
  [0, 'Until lifted'],
  [3600, '1 hour'],
  [86_400, '1 day'],
  [604_800, '7 days'],
  [2_592_000, '30 days'],
]

function form(view: View, action: string, user: Detail, inner: SafeHtml, cls = 'row'): SafeHtml {
  return html`<form class="${cls}" method="post" action="${view.base}/actions/${action}">${tokenField(view.admin)}
<input type="hidden" name="userId" value="${user.id}">${inner}</form>`
}

function accessCard(view: View, user: Detail): SafeHtml {
  const role = form(
    view,
    'set-role',
    user,
    html`<div class="field"><label for="role">Role</label><input id="role" name="role" value="${user.role ?? ''}" maxlength="200" required></div><button class="btn" type="submit">Save role</button>`,
  )
  const lengths = BAN_LENGTHS.map(
    ([seconds, label]) => html`<option value="${seconds}">${label}</option>`,
  )
  const ban = user.banned
    ? form(
        view,
        'unban',
        user,
        html`<span class="muted">Banned${user.banReason ? `: ${user.banReason}` : ''}${user.banExpires ? `, until ${formatDate(user.banExpires)}` : ''}.</span><button class="btn" type="submit">Lift ban</button>`,
      )
    : form(
        view,
        'ban',
        user,
        html`<div class="field"><label for="reason">Reason</label><input id="reason" name="reason" maxlength="500" placeholder="Optional"></div><div class="field"><label for="length">For</label><select id="length" name="length">${lengths}</select></div><button class="btn" type="submit">Ban user</button>`,
      )
  const roleForm = allows(view.admin, 'user:set-role') ? role : ''
  const banForm = allows(view.admin, 'user:ban') ? ban : ''
  if (!(roleForm || banForm)) return empty('Your role cannot change this user.')
  return html`<div class="pad stack">${roleForm}${banForm}</div>`
}

function sessionsCard(view: View, user: Detail, sessions: readonly Session[]): SafeHtml {
  const revokes = allows(view.admin, 'session:revoke')
  const rows = sessions.map((session) => [
    html`${clip(session.userAgent, 48)}`,
    html`<span class="mono">${session.ipAddress ?? '—'}</span>`,
    html`<span class="muted">${ago(session.createdAt, view.now)}</span>`,
    revokes
      ? form(
          view,
          'revoke-session',
          user,
          html`<input type="hidden" name="sessionId" value="${session.id}"><button class="btn" type="submit">End</button>`,
          'inline',
        )
      : html``,
  ])
  const all = form(
    view,
    'revoke-sessions',
    user,
    html`<button class="btn" type="submit">End all</button>`,
    'inline',
  )
  return section(
    'Sessions',
    table(
      ['Device', 'IP address', 'Started', html`<span class="sr-only">Actions</span>`],
      rows,
      'No active sessions.',
    ),
    sessions.length > 0 && revokes ? all : undefined,
  )
}

function dangerCard(view: View, user: Detail): SafeHtml {
  const confirm = form(
    view,
    'remove-user',
    user,
    html`<div class="field"><label for="confirm">Type ${user.email} to confirm</label><input id="confirm" name="confirm" autocomplete="off" maxlength="255" required></div><button class="btn danger" type="submit">Delete user</button>`,
  )
  return html`<section class="section"><div class="section-head"><h2>Delete user</h2></div><div class="card danger-zone"><div class="pad"><p class="sub">Deletes the account, its sessions and its sign-in methods for good.</p></div><div class="foot">${confirm}</div></div></section>`
}

/** One user: details, role, ban, sessions and deletion. Every action is an admin route. */
export async function userDetailPage(view: View, userId: string): Promise<SafeHtml | null> {
  const found = await view.bridge.get<Detail>('/admin/get-user', { userId })
  if (!found.data) return null
  const user = found.data
  // A role without session access gets a refusal here, and the section stays hidden.
  const listed = await view.bridge.get<{ sessions: Session[] }>('/admin/list-user-sessions', {
    userId,
  })
  const deletes = user.id !== view.admin.id && allows(view.admin, 'user:delete')
  const facts = html`<div class="pad"><dl class="facts"><div><dt>Email</dt><dd>${user.email}</dd></div><div><dt>User id</dt><dd class="mono">${user.id}</dd></div><div><dt>Joined</dt><dd>${formatDate(user.createdAt)}</dd></div><div><dt>Status</dt><dd>${userBadges(user)}</dd></div></dl></div>`
  const body = html`${noticeFor(view.url)}${pageHead(user.name, user.email)}
<div class="card">${facts}</div>${section('Access', accessCard(view, user))}
${listed.data ? sessionsCard(view, user, listed.data.sessions) : ''}${deletes ? dangerCard(view, user) : ''}`
  return framed(view.frame('/users'), user.name, body)
}
