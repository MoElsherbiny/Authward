import { initials, safeLogo } from '@authward/ui-core'
import h from '@solidjs/h'
import { createEffect, createSignal, createUniqueId, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'
import { Button } from './primitives'

/** One choice of a {@link Select}. */
export interface SelectOption {
  readonly value: string
  readonly label: string
}

/** Settings for {@link Select}. Through `h`, give `onChange` an argument. */
export interface SelectProps {
  readonly label: string
  readonly value: string
  readonly options: readonly SelectOption[]
  readonly onChange: (value: string) => void
  readonly disabled?: boolean | undefined
  readonly hideLabel?: boolean | undefined
}

/** A labeled native select, so keyboards and screen readers get the platform's own control. */
export function Select(props: SelectProps): SolidElement {
  const ui = useAuthUI()
  const id = createUniqueId()
  let element: HTMLSelectElement | undefined
  // Pick the option through the element, so no `value` attribute lands in the markup.
  createEffect(
    () => [props.value, props.options.length] as const,
    ([value]) => {
      if (element) element.selectedIndex = props.options.findIndex((o) => o.value === value)
    },
  )
  return h(
    'div',
    { class: () => ui().cx('field') },
    h(
      'label',
      { class: () => (props.hideLabel ? 'ag-sr-only' : ui().cx('label')), for: id },
      () => props.label,
    ),
    h(
      'select',
      {
        id,
        class: () => ui().cx('input'),
        ref: (el: HTMLSelectElement) => {
          element = el
        },
        disabled: () => Boolean(props.disabled),
        onChange: (event: Event) => props.onChange((event.target as HTMLSelectElement).value),
      },
      () => props.options.map((option) => h('option', { value: option.value }, option.label)),
    ),
  ) as unknown as SolidElement
}

/** Copies a secret to the clipboard and says so. The text itself is never logged. */
export function CopyButton(props: { readonly text: string }): SolidElement {
  const ui = useAuthUI()
  const [copied, setCopied] = createSignal(false)
  const copy = (): void => {
    const write = globalThis.navigator?.clipboard?.writeText(props.text)
    void write?.then(() => setCopied(true)).catch(() => setCopied(false))
  }
  return h(
    Button,
    { type: 'button', variant: 'secondary', onClick: (_event: unknown) => copy() },
    () => ui().t(copied() ? 'actions.copied' : 'actions.copy'),
  ) as unknown as SolidElement
}

/** A round picture, or initials when there is no safe `https` picture. */
export function avatar(person: {
  readonly name?: string | null | undefined
  readonly email?: string | null | undefined
  readonly image?: string | null | undefined
}): unknown {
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
