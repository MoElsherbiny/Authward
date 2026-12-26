import type { AuthUIValue, FlowError, RequestStep } from '@authward/ui-core'
import h from '@solidjs/h'
import type { Accessor } from 'solid-js'
import { Messages, NavLink } from './messages'
import { Button, Card, Stack } from './primitives'

type Text = () => string

/** Asks someone to sign in or up first, with links that lead back to this page. */
export function signInFirst(ui: Accessor<AuthUIValue>, title: Text, subtitle?: Text): unknown {
  const t = (key: string): string => ui().t(key)
  return h(Card, { title, subtitle, step: 'sign-in' }, () =>
    h(Stack, {}, [
      h(NavLink, { href: () => ui().links.signIn, label: () => t('actions.signIn') }),
      h(NavLink, { href: () => ui().links.signUp, label: () => t('actions.noAccount') }),
    ]),
  )
}

/** The loading line of a page that reads something first. */
export function loadingCard(ui: Accessor<AuthUIValue>, title: Text): unknown {
  return h(Card, { title, step: 'loading' }, () =>
    h('p', { class: ui().cx('hint'), role: 'status' }, ui().t('labels.loading')),
  )
}

/** Says why a page couldn't load, with a button to try again. */
export function retryCard(
  ui: Accessor<AuthUIValue>,
  error: () => FlowError | null,
  retry: () => void,
): unknown {
  return h(Card, { title: () => ui().t('titles.requestFailed'), step: 'error' }, () =>
    h(Stack, {}, [
      h(Messages, { error, notice: null }),
      h(Button, { type: 'button', onClick: (_event: unknown) => retry() }, () =>
        ui().t('actions.tryAgain'),
      ),
    ]),
  )
}

/** Every step of a request page except the question itself. */
export function requestStep(
  ui: Accessor<AuthUIValue>,
  step: Exclude<RequestStep, 'ready'>,
  page: {
    readonly title: Text
    readonly done: Text
    readonly error: () => FlowError | null
    readonly retry: () => void
  },
): unknown {
  switch (step) {
    case 'loading':
      return loadingCard(ui, page.title)
    case 'sign-in':
      return signInFirst(ui, page.title)
    case 'error':
      return retryCard(ui, page.error, page.retry)
    case 'done':
      return h(Card, { title: page.done, step: 'done' })
    case 'invalid':
      return h(Card, {
        title: () => ui().t('titles.requestInvalid'),
        subtitle: () => ui().t('hints.requestInvalid'),
        step: 'invalid',
      })
  }
}

/** Facts about a request, as pairs of a label and a value. Unknown ones are left out. */
export function details(rows: readonly (readonly [string, string | null])[]): unknown {
  const known = rows.filter(([, value]) => value !== null && value !== '')
  if (known.length === 0) return null
  return h(
    'dl',
    { class: 'ag-details' },
    known.map(([label, value]) => h('div', {}, [h('dt', {}, label), h('dd', {}, value)])),
  )
}
