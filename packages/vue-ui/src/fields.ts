import { type MessageKey, passwordIcons } from '@authward/ui-core'
import {
  type DefineSetupFnComponent,
  defineComponent,
  h,
  onMounted,
  ref,
  useId,
  type VNodeChild,
} from 'vue'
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
}

const FIELD_PROPS = [
  'label',
  'value',
  'onChange',
  'error',
  'errorValues',
  'hint',
  'type',
  'autoComplete',
  'inputMode',
  'name',
  'autoFocus',
  'code',
  'maxLength',
] as const

/** A labeled input. Errors are tied to it with `aria-describedby` and `aria-invalid`. */
export const Field: DefineSetupFnComponent<FieldProps> = defineComponent(
  (props: FieldProps, { slots }) => {
    const ui = useAuthUI()
    const id = useId()
    const input = ref<HTMLInputElement | null>(null)
    onMounted(() => {
      if (props.autoFocus) input.value?.focus()
    })
    return () => {
      const { cx, t } = ui.value
      const describedBy = [props.error ? `${id}-error` : '', props.hint ? `${id}-hint` : '']
        .filter(Boolean)
        .join(' ')
      return h('div', { class: cx('field') }, [
        h('label', { class: cx('label'), for: id }, props.label),
        h('div', { class: 'ag-input-row' }, [
          h('input', {
            ref: input,
            id,
            class: props.code ? `${cx('input')} ag-code` : cx('input'),
            name: props.name,
            type: props.type ?? 'text',
            value: props.value,
            autocomplete: props.autoComplete,
            inputmode: props.inputMode,
            maxlength: props.maxLength,
            spellcheck: false,
            autocapitalize: 'none',
            'aria-invalid': props.error ? true : undefined,
            'aria-describedby': describedBy || undefined,
            onInput: (event: Event) => props.onChange((event.target as HTMLInputElement).value),
          }),
          slots.action?.(),
        ]),
        props.hint ? h('p', { class: cx('hint'), id: `${id}-hint` }, props.hint) : null,
        props.error
          ? h('p', { class: cx('error'), id: `${id}-error` }, t(props.error, props.errorValues))
          : null,
      ])
    }
  },
  { name: 'AgField', props: [...FIELD_PROPS] },
)

/** The eye icon on the password toggle, hidden from screen readers (the button has a name). */
function eyeIcon(shown: boolean): VNodeChild {
  const paths = shown ? passwordIcons.hide : passwordIcons.show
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
    paths.map((d) => h('path', { d })),
  )
}

/** A password input with an eye button inside it that shows and hides what was typed. */
export const PasswordField: DefineSetupFnComponent<Omit<FieldProps, 'type'>> = defineComponent(
  (props: Omit<FieldProps, 'type'>) => {
    const ui = useAuthUI()
    const shown = ref(false)
    return () =>
      h(
        Field,
        { ...props, type: shown.value ? 'text' : 'password' },
        {
          action: () => {
            const label = ui.value.t(shown.value ? 'actions.hidePassword' : 'actions.showPassword')
            return h(
              'button',
              {
                type: 'button',
                class: 'ag-input-action',
                'aria-pressed': shown.value,
                title: label,
                onClick: () => {
                  shown.value = !shown.value
                },
              },
              [eyeIcon(shown.value), h('span', { class: 'ag-sr-only' }, label)],
            )
          },
        },
      )
  },
  { name: 'AgPasswordField', props: FIELD_PROPS.filter((key) => key !== 'type') },
)
