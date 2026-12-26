import type { DevtoolsEvent, DevtoolsState } from '../types'

/** One label and value in a panel section. */
export interface Row {
  readonly label: string
  readonly value: string
}

/** One block of the panel, such as Session or Recent events. */
export interface Section {
  readonly title: string
  readonly rows: readonly Row[]
  /** Shown when there are no rows. */
  readonly empty?: string
  /** A short line under the rows. */
  readonly note?: string
}

/** The names of the cookies scripts can read that start with the prefix. Values stay out. */
export function cookieNames(cookie: string, prefix: string): string[] {
  return cookie
    .split(';')
    .map((part) => part.trim().split('=')[0] ?? '')
    .filter((name) => name.length > 0 && name.replace(/^__(Secure|Host)-/, '').startsWith(prefix))
}

/** A date as the reader's local time, such as "Dec 23, 10:04:12". */
export function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function sessionSection(state: DevtoolsState): Section {
  const { user, session } = state
  return {
    title: 'Session',
    rows: [
      { label: 'User', value: user.name || user.id },
      {
        label: 'Email',
        value: `${user.email} (${user.emailVerified ? 'verified' : 'not verified'})`,
      },
      { label: 'Session', value: session.id },
      { label: 'Started', value: formatTime(session.createdAt) },
      { label: 'Expires', value: formatTime(session.expiresAt) },
      { label: 'IP address', value: session.ipAddress ?? 'Unknown' },
      { label: 'Device', value: session.userAgent ?? 'Unknown' },
    ],
  }
}

function cookieSection(names: readonly string[]): Section {
  return {
    title: 'Cookies',
    rows: names.map((name) => ({ label: name, value: 'readable by scripts' })),
    empty: 'No Authward cookie is readable by scripts.',
    note: 'The session cookie is httpOnly, so scripts, this panel included, can never read it.',
  }
}

function settingsSection(state: DevtoolsState): Section {
  const { settings } = state
  const secure = settings.secureCookies === null ? 'per request' : String(settings.secureCookies)
  return {
    title: 'Settings',
    rows: [
      { label: 'Base path', value: settings.basePath || '/' },
      { label: 'Base URL', value: settings.baseURL ?? 'from trusted request origins' },
      { label: 'Rate limits', value: settings.rateLimit ? 'on' : 'off' },
      { label: 'Secure cookies', value: secure },
    ],
  }
}

function eventValue(event: DevtoolsEvent): string {
  const where = event.ipAddress ? ` from ${event.ipAddress}` : ''
  return `${formatTime(event.at)}${where}`
}

/** Everything the panel shows, in order. */
export function sections(state: DevtoolsState, cookies: readonly string[]): Section[] {
  return [
    sessionSection(state),
    cookieSection(cookies),
    {
      title: 'Plugins',
      rows: state.plugins.map((id, index) => ({ label: String(index + 1), value: id })),
      empty: 'No plugins.',
    },
    settingsSection(state),
    {
      title: 'Recent events',
      rows: state.events.map((event) => ({ label: event.type, value: eventValue(event) })),
      empty: 'No events since the server started.',
    },
  ]
}

/** What to tell the developer when the state can't be loaded. */
export function failureMessage(status: number): string {
  if (status === 401) return 'Sign in to see your session.'
  if (status === 404)
    return 'Devtools are off on the server. Add devtools() to your plugins and run in development.'
  if (status === 429) return 'Too many refreshes. Wait a minute and try again.'
  return `The server answered ${status}.`
}
