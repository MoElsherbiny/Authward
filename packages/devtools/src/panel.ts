import { buildPanel, type PanelElements, showSections, showStatus } from './panel/render'
import { cookieNames, failureMessage, sections } from './panel/view'
import type { DevtoolsState } from './types'

export type { Row, Section } from './panel/view'
export { cookieNames, failureMessage, formatTime, sections } from './panel/view'
export type { DevtoolsEvent, DevtoolsState } from './types'

/** Options for {@link mountDevtools}. */
export interface PanelOptions {
  /** Where the auth server lives. Default: this page's origin. */
  readonly baseURL?: string
  /** Where the auth routes live. Default `/api/auth`. */
  readonly basePath?: string
  /** The fetch to use. Default the global `fetch`. */
  readonly fetch?: typeof fetch
  /** Which corner the button sits in. Default `right`. */
  readonly side?: 'left' | 'right'
  /** Open the panel straight away. Default `false`. */
  readonly open?: boolean
  /** Where to add the panel. Default `document.body`. */
  readonly target?: HTMLElement
}

/** A mounted panel. */
export interface DevtoolsPanel {
  open(): Promise<void>
  close(): void
  refresh(): Promise<void>
  /** Removes the panel and its listeners. */
  unmount(): void
}

async function load(url: string, fetcher: typeof fetch): Promise<DevtoolsState | number> {
  const response = await fetcher(url, {
    credentials: 'include',
    headers: { accept: 'application/json' },
  })
  if (!response.ok) return response.status
  return (await response.json()) as DevtoolsState
}

function setOpen(parts: PanelElements, open: boolean): void {
  parts.panel.hidden = !open
  parts.toggle.setAttribute('aria-expanded', String(open))
  parts.toggle.setAttribute('aria-label', `${open ? 'Close' : 'Open'} Authward devtools`)
}

/** Without its trailing slashes. A loop, as `/\/+$/` takes quadratic time on long runs. */
function trimSlashes(value: string): string {
  let end = value.length
  while (value[end - 1] === '/') end--
  return value.slice(0, end)
}

/**
 * Adds a small panel to the page that shows the signed-in user's session, the Authward
 * cookies scripts can read, the active plugins and recent security events. It reads them
 * from the `devtools()` server plugin, which answers only in development. Load it only in
 * development builds, for example behind `import.meta.env.DEV`.
 * @example
 * if (import.meta.env.DEV) {
 *   const { mountDevtools } = await import('@authward/devtools/panel')
 *   mountDevtools()
 * }
 */
export function mountDevtools(options: PanelOptions = {}): DevtoolsPanel {
  const fetcher = options.fetch ?? globalThis.fetch.bind(globalThis)
  const baseURL = trimSlashes(options.baseURL ?? '')
  const basePath = trimSlashes(options.basePath ?? '/api/auth')
  const url = `${baseURL}${basePath}/devtools/state`
  const parts = buildPanel(options.side ?? 'right')
  ;(options.target ?? document.body).append(parts.host)

  async function refresh(): Promise<void> {
    showStatus(parts.body, 'Loading…', 'info')
    try {
      const result = await load(url, fetcher)
      if (typeof result === 'number') showStatus(parts.body, failureMessage(result), 'error')
      else
        showSections(
          parts.body,
          sections(result, cookieNames(document.cookie, result.settings.cookiePrefix)),
        )
    } catch {
      showStatus(parts.body, `Couldn't reach ${url}.`, 'error')
    }
  }
  async function open(): Promise<void> {
    setOpen(parts, true)
    parts.close.focus()
    await refresh()
  }
  function close(): void {
    setOpen(parts, false)
    parts.toggle.focus()
  }
  const onToggle = (): void => void (parts.panel.hidden ? open() : close())
  const onRefresh = (): void => void refresh()
  const onKey = (event: Event): void => {
    if ('key' in event && event.key === 'Escape' && !parts.panel.hidden) close()
  }
  parts.toggle.addEventListener('click', onToggle)
  parts.refresh.addEventListener('click', onRefresh)
  parts.close.addEventListener('click', close)
  parts.panel.addEventListener('keydown', onKey)
  parts.shadow.addEventListener('keydown', onKey)
  parts.host.addEventListener('keydown', onKey)
  if (options.open) void open()
  return {
    open,
    close,
    refresh,
    unmount() {
      parts.toggle.removeEventListener('click', onToggle)
      parts.refresh.removeEventListener('click', onRefresh)
      parts.close.removeEventListener('click', close)
      parts.panel.removeEventListener('keydown', onKey)
      parts.shadow.removeEventListener('keydown', onKey)
      parts.host.removeEventListener('keydown', onKey)
      parts.host.remove()
    },
  }
}
