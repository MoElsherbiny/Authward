import type { AuthUIValue, FlowError, RequestStep } from '@authward/ui-core'
import { h, type VNode } from 'vue'
import { Messages, NavLink } from './messages'
import { Button, Card, Stack } from './primitives'

/** Asks someone to sign in or up first, with links that lead back to this page. */
export function signInFirst(ui: AuthUIValue, title: string, hint?: string): VNode {
  const { t, links } = ui
  return h(Card, { title, subtitle: hint, step: 'sign-in' }, () =>
    h(Stack, null, () => [
      h(NavLink, { href: links.signIn, label: t('actions.signIn') }),
      h(NavLink, { href: links.signUp, label: t('actions.noAccount') }),
    ]),
  )
}

/** The loading line of a page that reads something first. */
export function loadingCard(ui: AuthUIValue, title: string): VNode {
  return h(Card, { title, step: 'loading' }, () =>
    h('p', { class: ui.cx('hint'), role: 'status' }, ui.t('labels.loading')),
  )
}

/** Says why a page couldn't load, with a button to try again. */
export function retryCard(ui: AuthUIValue, error: FlowError | null, onRetry: () => void): VNode {
  return h(Card, { title: ui.t('titles.requestFailed'), step: 'error' }, () =>
    h(Stack, null, () => [
      h(Messages, { error, notice: null }),
      h(Button, { type: 'button', onClick: onRetry }, () => ui.t('actions.tryAgain')),
    ]),
  )
}

/** Every step of a request page except the question itself. `null` when it is time to ask. */
export function requestStep(
  ui: AuthUIValue,
  state: { readonly step: RequestStep; readonly error: FlowError | null },
  page: { readonly title: string; readonly done: string; readonly onRetry: () => void },
): VNode | null {
  switch (state.step) {
    case 'ready':
      return null
    case 'loading':
      return loadingCard(ui, page.title)
    case 'sign-in':
      return signInFirst(ui, page.title)
    case 'error':
      return retryCard(ui, state.error, page.onRetry)
    case 'done':
      return h(Card, { title: page.done, step: 'done' })
    case 'invalid':
      return h(Card, {
        title: ui.t('titles.requestInvalid'),
        subtitle: ui.t('hints.requestInvalid'),
        step: 'invalid',
      })
  }
}

/** Facts about a request, as pairs of a label and a value. Unknown ones are left out. */
export function details(rows: readonly (readonly [string, string | null])[]): VNode | null {
  const known = rows.filter(([, value]) => value !== null && value !== '')
  if (known.length === 0) return null
  return h(
    'dl',
    { class: 'ag-details' },
    known.map(([label, value]) => h('div', { key: label }, [h('dt', label), h('dd', value ?? '')])),
  )
}
