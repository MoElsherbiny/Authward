import { type TwoFactorData, twoFactorFlow, twoFactorView } from '@authward/ui-core'
import { type ReactNode, useState } from 'react'
import { useAuthUI } from '../context'
import {
  Button,
  Card,
  Field,
  Form,
  LinkButton,
  Messages,
  NavLink,
  ResendButton,
} from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link TwoFactor}. */
export interface TwoFactorProps {
  /** The step to finish: a sign-in flow's `data`, or `route.challenge` after a redirect. */
  readonly challenge: TwoFactorData
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: (() => void) | undefined
  /** Goes back to the first step. Without it, a link to the sign-in page shows. */
  readonly onCancel?: (() => void) | undefined
  /** Offer "trust this device". Default: when the server can remember devices. */
  readonly offerTrustDevice?: boolean | undefined
}

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
export function TwoFactor(props: TwoFactorProps): ReactNode {
  const { client, t, links, features, passkey } = useAuthUI()
  const flow = useFlowInstance(
    () => twoFactorFlow(client, { challenge: props.challenge, passkey: passkey.signIn }),
    props.challenge,
  )
  const state = useFlowState(flow)
  const [trust, setTrust] = useState(false)
  useDone(state.step, props.onSignedIn)
  if (state.step === 'done') return <Card title={t('titles.done')} step="done" />
  const { method, others, passkeyOnly, sends, trustDays } = twoFactorView(
    state.data ?? props.challenge,
    {
      canUsePasskey: passkey.signIn !== undefined,
      trustDeviceDays: features.trustDeviceDays,
      offerTrustDevice: props.offerTrustDevice,
    },
  )
  const busy = state.status === 'submitting'
  return (
    <Card title={t('titles.twoFactor')} subtitle={t(`hints.${method}`)} step="two-factor">
      <Form onSubmit={() => void (passkeyOnly ? flow.passkey() : flow.submit(trust))}>
        <Messages error={state.error} notice={state.notice} />
        {passkeyOnly ? null : (
          <Field
            key={method}
            label={t(`methods.${method}`)}
            value={state.values.code}
            onChange={(value) => flow.setField('code', value)}
            error={state.fieldErrors.code}
            autoComplete="one-time-code"
            inputMode={method === 'backup-code' ? 'text' : 'numeric'}
            maxLength={40}
            code
            autoFocus
          />
        )}
        {trustDays > 0 ? (
          <label className="ag-check">
            <input
              type="checkbox"
              checked={trust}
              onChange={(event) => setTrust(event.target.checked)}
            />
            {t('labels.trustDevice', { count: trustDays })}
          </label>
        ) : null}
        <Button busy={busy}>{t(passkeyOnly ? 'actions.usePasskey' : 'actions.verify')}</Button>
        {sends ? (
          <ResendButton resendIn={state.resendIn} busy={busy} onSend={() => void flow.sendCode()} />
        ) : null}
        {others.map((other) => (
          <LinkButton
            key={other}
            label={t(`methods.${other}`)}
            onClick={() => flow.switchMethod(other)}
          />
        ))}
        {props.onCancel ? (
          <LinkButton label={t('actions.back')} onClick={props.onCancel} />
        ) : (
          <NavLink href={links.signIn} label={t('actions.back')} />
        )}
      </Form>
    </Card>
  )
}
