import { type MemberItem, rolesFor } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from './context'
import { roleLabel } from './list-parts'
import { Choice } from './org-parts'
import { Button } from './primitives'

/** A role picker that changes nothing until "Save", so a stray tap is safe. */
export function RolePicker(props: {
  readonly item: MemberItem
  readonly roles: readonly string[]
  readonly locked: boolean
  readonly busy: boolean
  readonly onSave: (role: string) => Promise<boolean>
}): ReactNode {
  const { t } = useAuthUI()
  const { item, locked } = props
  const [picked, setPicked] = useState<string | null>(null)
  const role = picked ?? item.role
  const save = (): void => void props.onSave(role).then(() => setPicked(null))
  return (
    <>
      <Choice
        label={t('labels.roleOf', { name: item.name })}
        hideLabel
        value={role}
        options={rolesFor(props.roles, item.role).map((value) => ({
          value,
          label: roleLabel(t, value),
        }))}
        disabled={locked}
        onChange={setPicked}
      />
      {role === item.role ? null : (
        <Button busy={props.busy} disabled={locked} onPress={save}>
          {t('actions.save')}
        </Button>
      )}
    </>
  )
}
