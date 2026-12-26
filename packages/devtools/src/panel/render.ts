import { STYLES } from './styles'
import type { Section } from './view'

/** The parts of the panel that change after it is built. */
export interface PanelElements {
  readonly host: HTMLElement
  readonly shadow: ShadowRoot
  readonly toggle: HTMLButtonElement
  readonly panel: HTMLElement
  readonly refresh: HTMLButtonElement
  readonly close: HTMLButtonElement
  readonly body: HTMLElement
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  // Text only, never HTML: event details and user agents come from outside.
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function button(text: string, label: string, className?: string): HTMLButtonElement {
  const node = element('button', text, className)
  node.type = 'button'
  node.setAttribute('aria-label', label)
  return node
}

/** Builds the toggle button and the closed panel inside a shadow root. */
export function buildPanel(side: 'left' | 'right'): PanelElements {
  const host = element('div')
  host.setAttribute('data-authward-devtools', '')
  const shadow = host.attachShadow({ mode: 'open' })
  const style = element('style', STYLES)
  const root = element('div', undefined, 'root')
  root.dataset.side = side
  const panel = element('div', undefined, 'panel')
  panel.id = 'authward-devtools'
  panel.hidden = true
  panel.tabIndex = -1
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Authward devtools')
  const header = element('header')
  const refresh = button('Refresh', 'Refresh the session and events')
  const close = button('Close', 'Close devtools')
  header.append(element('h2', 'Authward devtools'), refresh, close)
  const body = element('div', undefined, 'body')
  panel.append(header, body)
  const toggle = button('Auth', 'Open Authward devtools', 'toggle')
  toggle.setAttribute('aria-expanded', 'false')
  toggle.setAttribute('aria-controls', panel.id)
  root.append(panel, toggle)
  shadow.append(style, root)
  return { host, shadow, toggle, panel, refresh, close, body }
}

function sectionNode(section: Section): HTMLElement {
  const node = element('section')
  node.append(element('h3', section.title))
  if (section.rows.length === 0) node.append(element('p', section.empty ?? 'Nothing yet.', 'muted'))
  else {
    const list = element('dl')
    for (const row of section.rows) list.append(element('dt', row.label), element('dd', row.value))
    node.append(list)
  }
  if (section.note) node.append(element('p', section.note, 'muted'))
  return node
}

/** Replaces the panel body with these sections. */
export function showSections(body: HTMLElement, list: readonly Section[]): void {
  body.replaceChildren(...list.map(sectionNode))
}

/** Replaces the panel body with one status line. */
export function showStatus(body: HTMLElement, text: string, tone: 'info' | 'error'): void {
  const line = element('p', text, 'status')
  line.dataset.tone = tone
  line.setAttribute('role', tone === 'error' ? 'alert' : 'status')
  body.replaceChildren(line)
}
