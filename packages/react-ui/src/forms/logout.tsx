import { logoutFlow } from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Messages, NavLink, Stack } from '../primitives'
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
  const { client, t, navigate } = useAuthUI()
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
    if (url) navigate(url)
  }
  return (
    <Card title={title} subtitle={t('hints.logout')} step="ready">
      <Stack>
        <Messages error={state.error} notice={null} />
        <Button type="button" busy={state.status === 'submitting'} onClick={() => void confirm()}>
          {t('actions.signOut')}
        </Button>
        <NavLink href={props.homeURL} label={t('actions.stay')} />
      </Stack>
    </Card>
  )
}
