import type { AuthUIValue, ListState } from '@authward/ui-core'
import { type DefineSetupFnComponent, defineComponent, h, ref, type VNodeChild } from 'vue'
import { useAuthUI } from './context'
import { Messages } from './messages'
import { Button } from './primitives'

/** Settings for {@link ConfirmButton}. */
export interface ConfirmButtonProps {
  readonly label: string
  readonly busy?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly onConfirm: () => void
}

/**
 * A button for a step that can't be undone. The first press arms it and the label asks
 * for a second press, so one stray tap never signs out a device or removes a passkey.
 */
export const ConfirmButton: DefineSetupFnComponent<ConfirmButtonProps> = defineComponent(
  (props: ConfirmButtonProps) => {
    const ui = useAuthUI()
    const armed = ref(false)
    const press = (): void => {
      if (!armed.value) {
        armed.value = true
        return
      }
      armed.value = false
      props.onConfirm()
    }
    return () =>
      h(
        Button,
        {
          type: 'button',
          variant: armed.value ? 'danger' : 'secondary',
          busy: props.busy,
          disabled: props.disabled,
          onClick: press,
        },
        () => (armed.value ? ui.value.t('actions.confirmAgain') : props.label),
      )
  },
  { name: 'AgConfirmButton', props: ['label', 'busy', 'disabled', 'onConfirm'] },
)

/** A list's messages and loading line, shared by the list screens. */
export function listStatusLine<T>(ui: AuthUIValue, state: ListState<T>): VNodeChild[] {
  return [
    h(Messages, { error: state.error, notice: state.notice }),
    state.status === 'loading' && state.items.length === 0
      ? h('p', { class: ui.cx('hint'), role: 'status' }, ui.t('labels.loading'))
      : null,
  ]
}

/** One row of a list: text on one side, actions on the other. */
export function listItem(
  ui: AuthUIValue,
  key: string,
  title: VNodeChild,
  detail: VNodeChild,
  actions: VNodeChild[] | null,
): VNodeChild {
  return h('li', { class: 'ag-item', key }, [
    h('span', { class: 'ag-item-text' }, [
      h('span', { class: ui.cx('label') }, [title]),
      detail ? h('span', { class: ui.cx('hint') }, [detail]) : null,
    ]),
    actions ? h('span', { class: 'ag-row' }, actions) : null,
  ])
}

/** Formats a date in the screen's language, or nothing when it's missing. */
export function formatDate(locale: string, date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
}
