import { type MemberItem, rolesFor } from '@authward/ui-core'
import { type DefineSetupFnComponent, defineComponent, h, ref } from 'vue'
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
export const RolePicker: DefineSetupFnComponent<RolePickerProps> = defineComponent(
  (props: RolePickerProps) => {
    const ui = useAuthUI()
    const picked = ref<string | null>(null)
    const save = async (role: string): Promise<void> => {
      await props.onSave(role)
      picked.value = null
    }
    return () => {
      const { t } = ui.value
      const { item } = props
      const role = picked.value ?? item.role
      return [
        h(Select, {
          label: t('labels.roleOf', { name: item.name }),
          hideLabel: true,
          value: role,
          options: rolesFor(props.roles, item.role).map((value) => ({
            value,
            label: roleLabel(t, value),
          })),
          disabled: props.locked,
          onChange: (value: string) => {
            picked.value = value
          },
        }),
        role === item.role
          ? null
          : h(
              Button,
              {
                type: 'button',
                busy: props.busy,
                disabled: props.locked,
                onClick: () => void save(role),
              },
              () => t('actions.save'),
            ),
      ]
    }
  },
  { name: 'AgRolePicker', props: ['item', 'roles', 'locked', 'busy', 'onSave'] },
)
