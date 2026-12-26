import { initials, safeLogo } from '@authward/ui-core'
import {
  type DefineSetupFnComponent,
  defineComponent,
  h,
  onMounted,
  onUpdated,
  ref,
  useId,
  type VNode,
} from 'vue'
import { useAuthUI } from './context'
import { Button } from './primitives'

/** One choice of a {@link Select}. */
export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** Settings for {@link Select}. */
export interface SelectProps {
  readonly label: string
  readonly value: string
  readonly options: readonly SelectOption[]
  readonly onChange: (value: string) => void
  readonly disabled?: boolean | undefined
  readonly hideLabel?: boolean | undefined
}

/** A labeled native select, so keyboards and screen readers get the platform's own control. */
export const Select: DefineSetupFnComponent<SelectProps> = defineComponent(
  (props: SelectProps) => {
    const ui = useAuthUI()
    const id = useId()
    const element = ref<HTMLSelectElement | null>(null)
    // Pick the option through the element, so no `value` attribute lands in the markup.
    const pick = (): void => {
      const select = element.value
      if (select) select.selectedIndex = props.options.findIndex((o) => o.value === props.value)
    }
    onMounted(pick)
    onUpdated(pick)
    return () =>
      h('div', { class: ui.value.cx('field') }, [
        h(
          'label',
          { class: props.hideLabel ? 'ag-sr-only' : ui.value.cx('label'), for: id },
          props.label,
        ),
        h(
          'select',
          {
            id,
            class: ui.value.cx('input'),
            ref: element,
            disabled: props.disabled,
            onChange: (event: Event) => props.onChange((event.target as HTMLSelectElement).value),
          },
          props.options.map((option) =>
            h('option', { key: option.value, value: option.value }, option.label),
          ),
        ),
      ])
  },
  { name: 'AgSelect', props: ['label', 'value', 'options', 'onChange', 'disabled', 'hideLabel'] },
)

/** Copies a secret to the clipboard and says so. The text itself is never logged. */
export const CopyButton: DefineSetupFnComponent<{ readonly text: string }> = defineComponent(
  (props: { readonly text: string }) => {
    const ui = useAuthUI()
    const copied = ref(false)
    const copy = (): void => {
      const write = globalThis.navigator?.clipboard?.writeText(props.text)
      void write
        ?.then(() => {
          copied.value = true
        })
        .catch(() => {
          copied.value = false
        })
    }
    return () =>
      h(Button, { type: 'button', variant: 'secondary', onClick: copy }, () =>
        ui.value.t(copied.value ? 'actions.copied' : 'actions.copy'),
      )
  },
  { name: 'AgCopyButton', props: ['text'] },
)

/** A round picture, or initials when there is no safe `https` picture. */
export function avatar(person: {
  readonly name?: string | null | undefined
  readonly email?: string | null | undefined
  readonly image?: string | null | undefined
}): VNode {
  const src = safeLogo(person.image)
  return src
    ? h('img', { class: 'ag-avatar', src, alt: '', referrerpolicy: 'no-referrer' })
    : h('span', { class: 'ag-avatar', 'aria-hidden': 'true' }, initials(person.name, person.email))
}

/** A role's display name, falling back to the role itself for custom roles. */
export function roleLabel(t: (key: string) => string, role: string): string {
  const key = `roles.${role}`
  const label = t(key)
  return label === key ? role : label
}
