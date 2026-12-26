import { allows } from './guard'
import type { SafeHtml } from './html'
import { TABS } from './layout'
import { auditPage } from './pages/audit'
import { connectionsPage } from './pages/connections'
import { apiKeysPage, organizationsPage, refusedPage, sessionsPage } from './pages/lists'
import { overviewPage } from './pages/overview'
import { userDetailPage } from './pages/user-detail'
import { usersPage } from './pages/users'
import { webhooksPage } from './pages/webhooks'
import type { View } from './view'

const PAGES: Readonly<Record<string, (view: View) => Promise<SafeHtml>>> = {
  '': overviewPage,
  '/users': usersPage,
  '/sessions': sessionsPage,
  '/organizations': organizationsPage,
  '/connections': connectionsPage,
  '/api-keys': apiKeysPage,
  '/webhooks': webhooksPage,
  '/audit-log': auditPage,
}

/**
 * Draws the page for a path inside the dashboard, or `null` when there is none. A page whose
 * permission the role lacks reads nothing and says so.
 */
export async function renderPage(view: View, sub: string): Promise<SafeHtml | null> {
  const user = /^\/users\/([^/]{1,255})$/.exec(sub)?.[1]
  if (user !== undefined) {
    let id: string
    try {
      id = decodeURIComponent(user)
    } catch {
      return null
    }
    return userDetailPage(view, id)
  }
  const render = Object.hasOwn(PAGES, sub) ? PAGES[sub] : undefined
  const tab = TABS.find(({ path }) => path === sub)
  if (!(render && tab)) return null
  return allows(view.admin, tab.permission) ? render(view) : refusedPage(view, sub, tab.label)
}
