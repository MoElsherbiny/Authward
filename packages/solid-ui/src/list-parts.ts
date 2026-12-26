import type { AuthUIValue, ListState } from '@authward/ui-core'
import h from '@solidjs/h'
import { type Accessor, createSignal, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'
import { Messages } from './messages'
import { Button } from './primitives'

/** Settings for {@link ConfirmButton}. Through `h`, give `onConfirm` an argument. */
export interface ConfirmButtonProps {
  readonly label: string
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly onConfirm: (event?: unknown) => void
}

/**
 * A button for a step that can't be undone. The first press arms it and the label asks
 * for a second press, so one stray tap never signs out a device or removes a passkey.
 */
export function ConfirmButton(props: ConfirmButtonProps): SolidElement {
  const ui = useAuthUI()
  const [armed, setArmed] = createSignal(false)
  const press = (): void => {
    if (!armed()) {
      setArmed(true)
      return
    }
    setArmed(false)
    props.onConfirm(undefined)
  }
  return h(
    Button,
    {
      type: 'button',
      variant: () => (armed() ? 'danger' : 'secondary'),
      busy: () => props.busy,
      disabled: () => props.disabled,
      onClick: (_event: unknown) => press(),
    },
    () => (armed() ? ui().t('actions.confirmAgain') : props.label),
  ) as unknown as SolidElement
}

/** A list's messages and loading line, shared by the list screens. */
export function listStatusLine<T>(ui: Accessor<AuthUIValue>, state: () => ListState<T>): unknown {
  return [
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    () =>
      state().status === 'loading' && state().items.length === 0
        ? h('p', { class: ui().cx('hint'), role: 'status' }, ui().t('labels.loading'))
        : null,
  ]
}

/** One row of a list: text on one side, actions on the other. */
export function listItem(
  ui: Accessor<AuthUIValue>,
  title: unknown,
  detail: unknown,
  actions: readonly unknown[] | null,
): unknown {
  return h('li', { class: 'ag-item' }, [
    h('span', { class: 'ag-item-text' }, [
      h('span', { class: () => ui().cx('label') }, title),
      detail ? h('span', { class: () => ui().cx('hint') }, detail) : null,
    ]),
    actions ? h('span', { class: 'ag-row' }, actions) : null,
  ])
}

/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
