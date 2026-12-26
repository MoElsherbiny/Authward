import { escapeHtml, html, SafeHtml } from './html'

type Tone = 'ok' | 'warn' | 'bad' | undefined

/** A small rounded label, such as a role or a status. */
export function badge(text: string, tone?: Tone): SafeHtml {
  return html`<span class="badge${tone ? ` ${tone}` : ''}">${text}</span>`
}

/** A page title with an optional line under it and actions on the right. */
export function pageHead(title: string, sub?: string, actions?: SafeHtml): SafeHtml {
  return html`<div class="head"><div><h1>${title}</h1>${sub ? html`<p class="sub">${sub}</p>` : ''}</div>${actions ?? ''}</div>`
}

/** One number on the overview. */
export function stat(label: string, value: string, href?: string): SafeHtml {
  const inner = html`<div class="label">${label}</div><div class="value">${value}</div>`
  return href
    ? html`<a class="card pad stat" href="${href}">${inner}</a>`
    : html`<div class="card pad stat">${inner}</div>`
}

/** A message for a list with nothing in it. */
export function empty(text: string): SafeHtml {
  return html`<div class="empty">${text}</div>`
}

/** A titled block with a card under it. */
export function section(title: string, body: SafeHtml, aside?: SafeHtml): SafeHtml {
  return html`<section class="section"><div class="section-head"><h2>${title}</h2>${aside ?? ''}</div><div class="card">${body}</div></section>`
}

/** A table. Cells are markup, so callers escape text through `html`. */
export function table(
  headers: readonly (string | SafeHtml)[],
  rows: readonly (readonly SafeHtml[])[],
  ifEmpty: string,
): SafeHtml {
  if (rows.length === 0) return empty(ifEmpty)
  return html`<div class="table-wrap"><table><thead><tr>${headers.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead><tbody>${rows.map((cells) => html`<tr>${cells.map((cell) => html`<td>${cell}</td>`)}</tr>`)}</tbody></table></div>`
}

/** Previous and next links for a list read in pages. */
export function pager(input: {
  readonly href: (offset: number) => string
  readonly offset: number
  readonly limit: number
  readonly shown: number
  readonly total?: number | undefined
}): SafeHtml {
  const { href, offset, limit, shown, total } = input
  const from = shown === 0 ? 0 : offset + 1
  const more = total === undefined ? shown === limit : offset + shown < total
  const of = total === undefined ? '' : ` of ${total.toLocaleString('en-US')}`
  const prev =
    offset > 0 ? html`<a class="btn" href="${href(Math.max(0, offset - limit))}">Previous</a>` : ''
  const next = more ? html`<a class="btn" href="${href(offset + limit)}">Next</a>` : ''
  const range = shown === 0 ? 'Nothing to show' : `Showing ${from}–${offset + shown}${of}`
  return html`<div class="pager"><span>${range}</span><span class="row">${prev}${next}</span></div>`
}

/** A success or error line at the top of a page. */
export function notice(text: string, tone: 'ok' | 'bad'): SafeHtml {
  return html`<div class="notice ${tone}" role="${tone === 'bad' ? 'alert' : 'status'}">${text}</div>`
}

/** Builds a dashboard link with a query, leaving out empty values. */
export function link(path: string, query: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '' && value !== 0) params.set(key, String(value))
  const text = params.toString()
  return text ? `${path}?${text}` : path
}

/** Text as code, for ids and key prefixes. */
export function code(text: string): SafeHtml {
  return new SafeHtml(`<span class="mono">${escapeHtml(text)}</span>`)
}
