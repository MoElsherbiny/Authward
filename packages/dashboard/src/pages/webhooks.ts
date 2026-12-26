import { badge, code, empty, link, pageHead, pager, section, table } from '../components'
import { PAGE } from '../data'
import { ago } from '../format'
import { allows } from '../guard'
import { html, type SafeHtml } from '../html'
import { framed, tokenField } from '../layout'
import { noticeFor } from '../notices'
import { offsetOf, textOf, type View } from '../view'

type Row = Record<string, unknown>

/** The host alone: a webhook address can carry a secret in its path. */
function hostOf(url: unknown): string {
  try {
    return new URL(String(url)).host
  } catch {
    return '—'
  }
}

function endpointStatus(row: Row): SafeHtml {
  if (row.enabled !== false) return badge('On', 'ok')
  return row.disabledReason === 'failing' ? badge('Off: failing', 'bad') : badge('Off')
}

function deliveryStatus(row: Row): SafeHtml {
  if (row.status === 'succeeded') return badge('Delivered', 'ok')
  return row.status === 'dead' ? badge('Failed', 'bad') : badge('Waiting', 'warn')
}

function replayForm(view: View, row: Row): SafeHtml {
  if (!allows(view.admin, 'webhook:replay')) return html``
  return html`<form class="inline" method="post" action="${view.base}/actions/replay-delivery">${tokenField(view.admin)}
<input type="hidden" name="deliveryId" value="${String(row.id)}"><button class="btn" type="submit">Send again</button></form>`
}

function filterForm(view: View, status: string | undefined, endpointId?: string): SafeHtml {
  const option = (value: string, label: string) =>
    html`<option value="${value}"${status === value ? html` selected` : ''}>${label}</option>`
  return html`<form class="row" method="get" action="${view.base}/webhooks"><input type="hidden" name="endpointId" value="${endpointId ?? ''}">
<div class="field"><label for="status">Show</label><select id="status" name="status">${option('', 'Every delivery')}${option('pending', 'Waiting')}${option('succeeded', 'Delivered')}${option('dead', 'Failed')}</select></div>
<button class="btn" type="submit">Filter</button></form>`
}

/** Webhook endpoints and what was sent to them, with a button to send one again. */
export async function webhooksPage(view: View): Promise<SafeHtml> {
  const { data, url, base, now } = view
  const head = 'Events sent to your own and your customers’ servers.'
  if (!data.has('webhookEndpoint'))
    return framed(
      view.frame('/webhooks'),
      'Webhooks',
      html`${pageHead('Webhooks', head)}${section('Webhooks', empty('Add the webhooks plugin to see deliveries here.'))}`,
    )
  const offset = offsetOf(url)
  const status = textOf(url, 'status', 16)
  const endpointId = textOf(url, 'endpointId')
  const endpoints = await data.webhookEndpoints()
  const deliveries = await data.webhookDeliveries(offset, { status, endpointId })
  const names = await data.organizationNames(endpoints.map((row) => row.organizationId))
  const hosts = new Map(endpoints.map((row) => [row.id, hostOf(row.url)]))
  const endpointRows = endpoints.map((row) => [
    html`<a class="primary" href="${link(`${base}/webhooks`, { endpointId: String(row.id) })}">${hostOf(row.url)}</a>`,
    html`${row.organizationId ? (names.get(String(row.organizationId)) ?? 'Removed organization') : 'Your app'}`,
    code(Array.isArray(row.events) ? row.events.join(', ') : ''),
    endpointStatus(row),
  ])
  const deliveryRows = deliveries.map((row) => [
    code(String(row.eventType)),
    html`${hosts.get(row.endpointId) ?? '—'}`,
    html`${deliveryStatus(row)} <span class="muted">${row.lastError ? String(row.lastStatus ?? row.lastError) : ''}</span>`,
    html`${String(row.attempts)}`,
    html`<span class="muted">${ago(row.createdAt, now)}</span>`,
    replayForm(view, row),
  ])
  const href = (next: number) => link(`${base}/webhooks`, { status, endpointId, offset: next })
  const columns = [
    'Event',
    'Endpoint',
    'Result',
    'Tries',
    'When',
    html`<span class="sr-only">Actions</span>`,
  ]
  const body = html`${table(columns, deliveryRows, 'No deliveries match.')}${pager({ href, offset, limit: PAGE, shown: deliveries.length })}`
  return framed(
    view.frame('/webhooks'),
    'Webhooks',
    html`${noticeFor(url)}${pageHead('Webhooks', head, filterForm(view, status, endpointId))}${section('Endpoints', table(['Host', 'Owner', 'Events', 'Status'], endpointRows, 'No endpoints yet.'))}${section('Deliveries', body)}`,
  )
}
