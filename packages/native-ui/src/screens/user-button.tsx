import { accountMenuFlow } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink } from '../controls'
import { Avatar } from '../org-parts'
import { Button, Messages, useStyles } from '../primitives'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link UserButton}. */
export interface UserButtonProps {
  readonly user: {
    readonly name?: string | null | undefined
    readonly email: string
    readonly image?: string | null | undefined
  }
  /** The account settings screen. Shown only when the provider can open it safely. */
  readonly settingsURL?: string | undefined
  /** Runs after sign-out, such as to go back to the sign-in screen. */
  readonly onSignOut?: (() => void) | undefined
}

/** An avatar button that opens a small account panel: who is signed in, settings and sign out. */
export function UserButton(props: UserButtonProps): ReactNode {
  const { client, t } = useAuthUI()
  const s = useStyles()
  const flow = useFlowInstance(() => accountMenuFlow(client))
  const state = useFlowState(flow)
  const [open, setOpen] = useState(false)
  const { user } = props
  const name = user.name?.trim() || user.email
  return (
    <View style={s.field}>
      <Pressable
        role="button"
        aria-expanded={open}
        aria-label={t('actions.accountMenu', { name })}
        onPress={() => setOpen((value) => !value)}
      >
        <Avatar name={user.name} email={user.email} image={user.image} />
      </Pressable>
      {open ? (
        <View style={s.card}>
          <Text style={s.label}>{name}</Text>
          <Text style={s.hint}>{t('labels.signedInAs', { email: user.email })}</Text>
          <Messages error={state.error} notice={null} />
          <NavLink href={props.settingsURL} label={t('actions.manageAccount')} />
          <Button
            variant="secondary"
            busy={state.status === 'submitting'}
            onPress={() => void flow.signOut().then((done) => done && props.onSignOut?.())}
          >
            {t('actions.signOut')}
          </Button>
        </View>
      ) : null}
    </View>
  )
}
