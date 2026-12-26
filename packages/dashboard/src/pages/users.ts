import { badge, link, pageHead, pager, section, table } from '../components'
import { ago, count, initials } from '../format'
import { html, type SafeHtml } from '../html'
import { framed } from '../layout'
import { noticeFor } from '../notices'
import { offsetOf, textOf, type View } from '../view'

/** One user as the admin plugin's list route returns them. */
export interface ListedUser {
  readonly id: string
  readonly name: string
  readonly email: string
  readonly emailVerified: boolean
  readonly role: string | null
  readonly banned: boolean | null
  readonly createdAt: string
}

type UserPage = { users: ListedUser[]; total: number; limit: number; offset: number }

const FILTERS: Readonly<Record<string, { field: string; value: string }>> = {
  banned: { field: 'banned', value: 'true' },
  unverified: { field: 'emailVerified', value: 'false' },
}

/** The role and status badges for a user. */
export function userBadges(user: ListedUser): SafeHtml {
  return html`${user.role ? badge(user.role, user.role.includes('admin') ? 'warn' : undefined) : ''} ${
    user.banned
      ? badge('Banned', 'bad')
      : user.emailVerified
        ? badge('Verified', 'ok')
        : badge('Unverified')
  }`
}

function searchForm(view: View, q: string | undefined, filter: string | undefined): SafeHtml {
  const option = (value: string, label: string) =>
    html`<option value="${value}"${filter === value ? html` selected` : ''}>${label}</option>`
  return html`<form class="row" method="get" action="${view.base}/users">
<div class="field"><label for="q">Search by email</label><input id="q" name="q" type="search" value="${q ?? ''}" placeholder="name@example.com" maxlength="255"></div>
<div class="field"><label for="filter">Show</label><select id="filter" name="filter">${option('', 'Everyone')}${option('banned', 'Banned')}${option('unverified', 'Unverified')}</select></div>
<button class="btn" type="submit">Search</button></form>`
}

/** Every user, searchable by email, through the admin plugin's list route. */
export async function usersPage(view: View): Promise<SafeHtml> {
  const q = textOf(view.url, 'q')
  const filterName = textOf(view.url, 'filter')
  const filter = filterName && Object.hasOwn(FILTERS, filterName) ? FILTERS[filterName] : undefined
  const offset = offsetOf(view.url)
  const answer = await view.bridge.get<UserPage>('/admin/list-users', {
    limit: 25,
    offset,
    sortBy: 'createdAt',
    sortDirection: 'desc',
    searchField: q ? 'email' : undefined,
    searchValue: q,
    filterField: filter?.field,
    filterValue: filter?.value,
  })
  const page = answer.data ?? { users: [], total: 0, limit: 25, offset }
  const rows = page.users.map((user) => [
    html`<a class="row" href="${view.base}/users/${encodeURIComponent(user.id)}"><span class="avatar">${initials(user.name)}</span><span><span class="primary">${user.name}</span><br><span class="muted">${user.email}</span></span></a>`,
    userBadges(user),
    html`<span class="muted">${ago(user.createdAt, view.now)}</span>`,
  ])
  const href = (next: number) => link(`${view.base}/users`, { q, filter: filterName, offset: next })
  const body = html`${table(['User', 'Status', 'Joined'], rows, q ? 'No user has that email.' : 'No users yet.')}${pager({ href, offset, limit: 25, shown: page.users.length, total: page.total })}`
  return framed(
    view.frame('/users'),
    'Users',
    html`${noticeFor(view.url)}${pageHead('Users', 'Everyone who has an account.', searchForm(view, q, filterName))}${section(count(page.total, 'user'), body)}`,
  )
}
