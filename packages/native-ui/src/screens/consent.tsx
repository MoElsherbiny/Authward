import { consentFlow, scopeText } from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { Linking, Text, View } from 'react-native'
import { useAuthUI } from '../context'
import { Hint } from '../list-parts'
import { Button, Card, Messages, useStyles } from '../primitives'
import { Details, requestStep } from '../request-parts'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link Consent}. */
export interface ConsentProps {
  /** The value of `?consent_request=` on your consent page. */
  readonly consentRequest: string | null | undefined
}

/**
 * The consent page of the OpenID provider: which app asks, for what, and where the answer
 * goes. It warns about apps nobody checked and about programs on the user's own device.
 */
export function Consent(props: ConsentProps): ReactNode {
  const { client, t } = useAuthUI()
  const s = useStyles()
  const { consentRequest } = props
  const flow = useFlowInstance(() => consentFlow(client, { consentRequest }), consentRequest)
  const state = useFlowState(flow)
  useEffect(() => {
    void flow.load()
  }, [flow])
  const app = state.data?.clientName ?? ''
  const other = requestStep(t, state, {
    title: app ? t('titles.consent', { app }) : t('labels.loading'),
    done: t('titles.redirecting'),
    onRetry: () => void flow.load(),
  })
  if (other || !state.data) return other
  const { data } = state
  const answer = async (send: () => Promise<string | null>): Promise<void> => {
    const url = await send()
    // Another app's address, checked by the flow, so the system opens it and not your router.
    if (url) await Linking.openURL(url)
  }
  const busy = state.status === 'submitting'
  return (
    <Card title={t('titles.consent', { app })} step="ready">
      <View style={s.form}>
        <Messages error={state.error} notice={null} />
        {data.verified ? null : <Hint>{t('hints.consentUnverified')}</Hint>}
        {data.onDevice ? <Hint>{t('hints.consentOnDevice')}</Hint> : null}
        {data.scopes.length > 0 ? (
          <>
            <Text style={s.label}>{t('hints.consentScopes')}</Text>
            <View role="list" style={s.field}>
              {data.scopes.map((scope) => (
                <Text key={scope} role="listitem" style={s.label}>
                  {`• ${scopeText(t, scope)}`}
                </Text>
              ))}
            </View>
          </>
        ) : null}
        <Details
          rows={[
            [t('labels.vouchedBy'), data.clientHost],
            [t('labels.resource'), data.resource],
            [t('labels.goesTo'), data.redirectOrigin],
          ]}
        />
        <Button busy={busy} onPress={() => void answer(flow.accept)}>
          {t('actions.allow')}
        </Button>
        <Button variant="secondary" disabled={busy} onPress={() => void answer(flow.deny)}>
          {t('actions.deny')}
        </Button>
      </View>
    </Card>
  )
}
