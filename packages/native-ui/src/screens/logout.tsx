import { logoutFlow } from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { Linking, View } from 'react-native'
import { useAuthUI } from '../context'
import { NavLink } from '../controls'
import { Button, Card, Messages, useStyles } from '../primitives'
import { requestStep } from '../request-parts'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link Logout}. */
export interface LogoutProps {
  /** The value of `?logout_request=` on your sign-out page. */
  readonly logoutRequest: string | null | undefined
  /** Where "Stay signed in" goes. */
  readonly homeURL?: string | undefined
}

/** Asks before it signs someone out for another app, since any site can link here. */
export function Logout(props: LogoutProps): ReactNode {
  const { client, t } = useAuthUI()
  const s = useStyles()
  const { logoutRequest } = props
  const flow = useFlowInstance(() => logoutFlow(client, { logoutRequest }), logoutRequest)
  const state = useFlowState(flow)
  useEffect(() => {
    void flow.load()
  }, [flow])
  const app = state.data?.clientName
  const title = app ? t('titles.logoutFrom', { app }) : t('titles.logout')
  const other = requestStep(t, state, {
    title,
    done: t('titles.signedOut'),
    onRetry: () => void flow.load(),
  })
  if (other) return other
  const confirm = async (): Promise<void> => {
    const url = await flow.confirm()
    // Another app's address, checked by the flow, so the system opens it and not your router.
    if (url) await Linking.openURL(url)
  }
  return (
    <Card title={title} subtitle={t('hints.logout')} step="ready">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        <Button busy={state.status === 'submitting'} onPress={() => void confirm()}>
          {t('actions.signOut')}
        </Button>
        <NavLink href={props.homeURL} label={t('actions.stay')} />
      </View>
    </Card>
  )
}
