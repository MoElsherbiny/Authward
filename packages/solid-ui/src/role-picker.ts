import { type MemberItem, rolesFor } from '@authward/ui-core'
import h from '@solidjs/h'
import { createSignal, type Element as SolidElement } from 'solid-js'
import { useAuthUI } from './context'
import { roleLabel, Select } from './org-parts'
import { Button } from './primitives'

/** Settings for {@link RolePicker}. */
export interface RolePickerProps {
  readonly item: MemberItem
  readonly roles: readonly string[]
  readonly locked: boolean
  readonly busy: boolean
  readonly onSave: (role: string) => Promise<boolean>
}

/** A role picker that changes nothing until "Save", so browsing with the keyboard is safe. */
export function RolePicker(props: RolePickerProps): SolidElement {
  const ui = useAuthUI()
  const [picked, setPicked] = createSignal<string | null>(null)
  const role = (): string => picked() ?? props.item.role
  const t = (key: string): string => ui().t(key)
  const save = async (): Promise<void> => {
    await props.onSave(role())
    setPicked(null)
  }
  return [
    h(Select, {
      label: () => ui().t('labels.roleOf', { name: props.item.name }),
      hideLabel: true,
      value: role,
      options: () =>
        rolesFor(props.roles, props.item.role).map((value) => ({
          value,
          label: roleLabel(t, value),
        })),
      disabled: () => props.locked,
      onChange: (value: string) => setPicked(value),
    }),
    () =>
      role() === props.item.role
        ? null
        : h(
            Button,
            {
              type: 'button',
              busy: () => props.busy,
              disabled: () => props.locked,
              onClick: (_event: unknown) => void save(),
            },
            () => t('actions.save'),
          ),
  ] as unknown as SolidElement
}
