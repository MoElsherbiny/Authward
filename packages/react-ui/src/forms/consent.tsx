import { consentFlow, scopeText } from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { useAuthUI } from '../context'
import { Button, Card, Messages, Stack } from '../primitives'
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
  const { client, t, cx, navigate } = useAuthUI()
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
    if (url) navigate(url)
  }
  const busy = state.status === 'submitting'
  return (
    <Card title={t('titles.consent', { app })} step="ready">
      <Stack>
        <Messages error={state.error} notice={null} />
        {data.verified ? null : <p className={cx('hint')}>{t('hints.consentUnverified')}</p>}
        {data.onDevice ? <p className={cx('hint')}>{t('hints.consentOnDevice')}</p> : null}
        {data.scopes.length > 0 ? (
          <>
            <p className={cx('label')}>{t('hints.consentScopes')}</p>
            <ul className="ag-scopes">
              {data.scopes.map((scope) => (
                <li key={scope}>{scopeText(t, scope)}</li>
              ))}
            </ul>
          </>
        ) : null}
        <Details
          rows={[
            [t('labels.vouchedBy'), data.clientHost],
            [t('labels.resource'), data.resource],
            [t('labels.goesTo'), data.redirectOrigin],
          ]}
        />
        <Button type="button" busy={busy} onClick={() => void answer(flow.accept)}>
          {t('actions.allow')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => void answer(flow.deny)}
        >
          {t('actions.deny')}
        </Button>
      </Stack>
    </Card>
  )
}
