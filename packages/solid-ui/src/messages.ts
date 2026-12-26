import {
  errorText,
  type FlowError,
  type MessageKey,
  passwordStrength,
  retryText,
  safeLinkHref,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { type Accessor, createMemo, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'

/** Settings for {@link Messages}. */
export interface MessagesProps {
  readonly error: FlowError | null
  readonly notice: MessageKey | null
  readonly values?: Readonly<Record<string, string | number>> | undefined
}

/** Shows the flow's error (announced at once) or notice (announced politely). */
export function Messages(props: MessagesProps): SolidElement {
  const ui = useAuthUI()
  return [
    h('div', { role: 'alert' }, () => {
      const { error } = props
      if (!error) return null
      const text = errorText(ui().t, error, props.values)
      return h('p', { class: ui().cx('alert'), 'data-tone': 'error' }, text)
    }),
    // Outside the alert, so a screen reader isn't told about every second.
    () => {
      const wait = retryText(ui().t, props.error)
      return wait ? h('p', { class: ui().cx('hint'), 'aria-hidden': 'true' }, wait) : null
    },
    h('div', { role: 'status' }, () =>
      props.notice
        ? h(
            'p',
            { class: ui().cx('alert'), 'data-tone': 'success' },
            ui().t(props.notice, props.values),
          )
        : null,
    ),
  ] as unknown as SolidElement
}

/** Settings for {@link StrengthMeter}. */
export interface StrengthMeterProps {
  readonly score: number
  readonly label: string
}

/** A password strength bar with a text label for screen readers and everyone else. */
export function StrengthMeter(props: StrengthMeterProps): SolidElement {
  const ui = useAuthUI()
  return h(
    'div',
    { class: () => ui().cx('field') },
    h(
      'div',
      { class: 'ag-meter', 'aria-hidden': 'true' },
      h('span', { style: () => ({ 'inline-size': `${(props.score / 4) * 100}%` }) }),
    ),
    h(
      'p',
      { class: () => ui().cx('hint'), 'aria-live': 'polite' },
      () => `${ui().t('labels.passwordStrength')}: ${ui().t(props.label)}`,
    ),
  ) as unknown as SolidElement
}

/** Settings for {@link NavLink}. */
export interface NavLinkProps {
  readonly href: string | undefined
  readonly label: string
}

/** A link to another screen, shown only when the app gave a safe address (no `javascript:`). */
export function NavLink(props: NavLinkProps): SolidElement {
  const ui = useAuthUI()
  return (() => {
    const href = safeLinkHref(props.href)
    return href ? h('a', { class: ui().cx('link'), href }, props.label) : null
  }) as unknown as SolidElement
}

/** The strength meter for a password, shown once something is typed. Built once, then updated. */
export function strengthFor(password: Accessor<string>): unknown {
  const typed = createMemo(() => password() !== '')
  const strength = createMemo(() => passwordStrength(password()))
  return () =>
    typed()
      ? h(StrengthMeter, { score: () => strength().score, label: () => strength().label })
      : null
}
