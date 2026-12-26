import { type MessageKey, passwordIcons } from '@authward/ui-core'
import h from '@solidjs/h'
import { createSignal, createUniqueId, onSettled, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'

/** Settings for {@link Field}. */
export interface FieldProps {
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly error?: MessageKey | undefined
  readonly errorValues?: Readonly<Record<string, string | number>> | undefined
  readonly hint?: string | undefined
  readonly type?: 'text' | 'email' | 'password' | 'tel' | undefined
  readonly autoComplete?: string | undefined
  readonly inputMode?: 'text' | 'email' | 'numeric' | 'tel' | undefined
  readonly name?: string | undefined
  readonly autoFocus?: boolean | undefined
  readonly code?: boolean | undefined
  readonly maxLength?: number | undefined
  /** Something to show beside the input, such as the show-password toggle. */
  readonly action?: SolidElement | undefined
}

/** A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`. */
export function Field(props: FieldProps): SolidElement {
  const ui = useAuthUI()
  const id = createUniqueId()
  let input: HTMLInputElement | undefined
  onSettled(() => {
    if (props.autoFocus) input?.focus()
  })
  const describedBy = (): string | undefined =>
    [props.error ? `${id}-error` : '', props.hint ? `${id}-hint` : ''].filter(Boolean).join(' ') ||
    undefined
  return h(
    'div',
    { class: () => ui().cx('field') },
    h('label', { class: () => ui().cx('label'), for: id }, () => props.label),
    h(
      'div',
      { class: 'ag-input-row' },
      h('input', {
        ref: (el: HTMLInputElement) => {
          input = el
        },
        id,
        class: () => (props.code ? `${ui().cx('input')} ag-code` : ui().cx('input')),
        name: () => props.name,
        type: () => props.type ?? 'text',
        value: () => props.value,
        // Mirrors the value into the attribute too, as React does, so the markup matches.
        defaultValue: () => props.value,
        autocomplete: () => props.autoComplete,
        inputmode: () => props.inputMode,
        maxlength: () => props.maxLength,
        spellcheck: 'false',
        autocapitalize: 'none',
        'aria-invalid': () => (props.error ? 'true' : undefined),
        'aria-describedby': describedBy,
        onInput: (event: Event) => props.onChange((event.target as HTMLInputElement).value),
      }),
      () => props.action,
    ),
    () => (props.hint ? h('p', { class: ui().cx('hint'), id: `${id}-hint` }, props.hint) : null),
    () =>
      props.error
        ? h(
            'p',
            { class: ui().cx('error'), id: `${id}-error` },
            ui().t(props.error, props.errorValues),
          )
        : null,
  ) as unknown as SolidElement
}

/** The eye icon on the password toggle, hidden from screen readers (the button has a name). */
function eyeIcon(shown: () => boolean): unknown {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    () => (shown() ? passwordIcons.hide : passwordIcons.show).map((d) => h('path', { d })),
  )
}

/** A password input with an eye button inside it that shows and hides what was typed. */
export function PasswordField(props: Omit<FieldProps, 'type' | 'action'>): SolidElement {
  const ui = useAuthUI()
  const [shown, setShown] = createSignal(false)
  const label = (): string => ui().t(shown() ? 'actions.hidePassword' : 'actions.showPassword')
  const toggle = h(
    'button',
    {
      type: 'button',
      class: 'ag-input-action',
      'aria-pressed': () => String(shown()),
      title: label,
      onClick: () => setShown((now) => !now),
    },
    eyeIcon(shown),
    h('span', { class: 'ag-sr-only' }, label),
  )
  return h(Field, {
    get label() {
      return props.label
    },
    get value() {
      return props.value
    },
    get error() {
      return props.error
    },
    get errorValues() {
      return props.errorValues
    },
    get hint() {
      return props.hint
    },
    get name() {
      return props.name
    },
    get autoComplete() {
      return props.autoComplete
    },
    get autoFocus() {
      return props.autoFocus
    },
    onChange: (value: string) => props.onChange(value),
    type: () => (shown() ? 'text' : 'password'),
    action: toggle,
  }) as unknown as SolidElement
}
