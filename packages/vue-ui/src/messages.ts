import {
  errorText,
  type FlowError,
  type MessageKey,
  retryText,
  safeLinkHref,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, defineComponent, h } from 'vue'
import { useAuthUI } from './context'

/** Settings for {@link Messages}. */
export interface MessagesProps {
  readonly error: FlowError | null
  readonly notice: MessageKey | null
  readonly values?: Readonly<Record<string, string | number>> | undefined
}

/** Shows the flow's error (announced at once) or notice (announced politely). */
export const Messages: DefineSetupFnComponent<MessagesProps> = defineComponent(
  (props: MessagesProps) => {
    const ui = useAuthUI()
    return () => {
      const { t, cx } = ui.value
      const wait = retryText(t, props.error)
      return [
        h('div', { role: 'alert' }, [
          props.error
            ? h(
                'p',
                { class: cx('alert'), 'data-tone': 'error' },
                errorText(t, props.error, props.values),
              )
            : null,
        ]),
        // Outside the alert, so a screen reader isn't told about every second.
        wait ? h('p', { class: cx('hint'), 'aria-hidden': 'true' }, wait) : null,
        h('div', { role: 'status' }, [
          props.notice
            ? h('p', { class: cx('alert'), 'data-tone': 'success' }, t(props.notice, props.values))
            : null,
        ]),
      ]
    }
  },
  { name: 'AgMessages', props: ['error', 'notice', 'values'] },
)

/** A password strength bar with a text label for screen readers and everyone else. */
export const StrengthMeter: DefineSetupFnComponent<{
  readonly score: number
  readonly label: string
}> = defineComponent(
  (props: { readonly score: number; readonly label: string }) => {
    const ui = useAuthUI()
    return () =>
      h('div', { class: ui.value.cx('field') }, [
        h('div', { class: 'ag-meter', 'aria-hidden': 'true' }, [
          h('span', { style: { inlineSize: `${(props.score / 4) * 100}%` } }),
        ]),
        h(
          'p',
          { class: ui.value.cx('hint'), 'aria-live': 'polite' },
          `${ui.value.t('labels.passwordStrength')}: ${ui.value.t(props.label)}`,
        ),
      ])
  },
  { name: 'AgStrengthMeter', props: ['score', 'label'] },
)

/** A link to another screen, shown only when the app gave a safe address (no `javascript:`). */
export const NavLink: DefineSetupFnComponent<{
  readonly href: string | undefined
  readonly label: string
}> = defineComponent(
  (props: { readonly href: string | undefined; readonly label: string }) => {
    const ui = useAuthUI()
    return () => {
      const href = safeLinkHref(props.href)
      return href ? h('a', { class: ui.value.cx('link'), href }, props.label) : null
    }
  },
  { name: 'AgNavLink', props: ['href', 'label'] },
)
