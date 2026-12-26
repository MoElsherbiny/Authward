import { canConfirmPassword, confirmPasswordFlow, stepUpFlow } from '@authward/ui-core'
import { type ReactNode, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { useAuthUI } from '../context'
import {
  Button,
  Card,
  Field,
  Form,
  Messages,
  NavLink,
  PasswordField,
  ResendButton,
  Stack,
} from '../primitives'
import { useDone, useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link StepUp}. */
export interface StepUpProps {
  /** Runs once the person confirmed it's them. */
  readonly onConfirmed: () => void
  readonly onCancel: () => void
}

/**
 * Asks for the second factor again before a sensitive change. `AuthUIProvider` shows it by
 * itself when the server wants a confirmation, so place it only on a page of your own.
 */
export function StepUp(props: StepUpProps): ReactNode {
  const { client, t, features, passkey } = useAuthUI()
  const flow = useFlowInstance(() => stepUpFlow(client, { passkey: passkey.signIn }))
  const state = useFlowState(flow)
  useDone(state.step, props.onConfirmed)
  const busy = state.status === 'submitting'
  return (
    <Card title={t('titles.stepUp')} subtitle={t('hints.stepUp')} step="step-up">
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={state.notice} />
        <Field
          label={t('labels.code')}
          value={state.values.code}
          onChange={(value) => flow.setField('code', value)}
          error={state.fieldErrors.code}
          autoComplete="one-time-code"
          inputMode="text"
          maxLength={40}
          code
          autoFocus
        />
        <Button busy={busy}>{t('actions.confirm')}</Button>
        <ResendButton
          label={t('actions.sendEmailCode')}
          resendIn={state.resendIn}
          busy={busy}
          onSend={() => void flow.sendCode('email-otp')}
        />
        {features.phoneCode ? (
          <ResendButton
            label={t('actions.sendTextCode')}
            resendIn={state.resendIn}
            busy={busy}
            onSend={() => void flow.sendCode('sms')}
          />
        ) : null}
        {features.passkey && passkey.signIn ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void flow.passkey()}
          >
            {t('actions.usePasskey')}
          </Button>
        ) : null}
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </Form>
    </Card>
  )
}

/** Asks for the password again, with a link to sign in some other way. */
function ConfirmPassword(props: StepUpProps): ReactNode {
  const { client, t, links } = useAuthUI()
  const flow = useFlowInstance(() => confirmPasswordFlow(client))
  const state = useFlowState(flow)
  useDone(state.step, props.onConfirmed)
  return (
    <Card title={t('titles.stepUp')} subtitle={t('hints.confirmPassword')} step="confirm-password">
      <Form onSubmit={() => void flow.submit()}>
        <Messages error={state.error} notice={null} />
        <PasswordField
          label={t('labels.password')}
          name="password"
          autoComplete="current-password"
          autoFocus
          value={state.values.password}
          onChange={(value) => flow.setField('password', value)}
          error={state.fieldErrors.password}
        />
        <Button busy={state.status === 'submitting'}>{t('actions.confirm')}</Button>
        <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </Form>
    </Card>
  )
}

/** Says that the last sign-in is too old, with a link to sign in again and come back. */
function Reauthenticate(props: { readonly onCancel: () => void }): ReactNode {
  const { t, links } = useAuthUI()
  return (
    <Card title={t('titles.reauthenticate')} subtitle={t('hints.reauthenticate')} step="sign-in">
      <Stack>
        <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
        <Button type="button" variant="secondary" onClick={props.onCancel}>
          {t('actions.cancel')}
        </Button>
      </Stack>
    </Card>
  )
}

function Dialog(props: {
  readonly label: string
  readonly onCancel: () => void
  readonly children?: ReactNode
}): ReactNode {
  const { cx } = useAuthUI()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal?.()
    // Closed before it goes away, so the browser gives focus back to where it was.
    return () => dialog?.close?.()
  }, [])
  return (
    <dialog
      ref={ref}
      className={cx('dialog')}
      aria-label={props.label}
      onCancel={(event) => {
        event.preventDefault()
        props.onCancel()
      }}
    >
      {props.children}
    </dialog>
  )
}

/** The prompt the provider shows while a call waits for a confirmation. */
export function StepUpPrompt(): ReactNode {
  const { stepUp, t, features } = useAuthUI()
  const { need, confirmed, cancel } = stepUp
  const wanted = useSyncExternalStore(need.subscribe, need.get, () => null)
  if (!wanted) return null
  const signIn = wanted === 'sign-in' && !canConfirmPassword(features)
  const Confirm = wanted === 'code' ? StepUp : ConfirmPassword
  return (
    <Dialog label={t(signIn ? 'titles.reauthenticate' : 'titles.stepUp')} onCancel={cancel}>
      {signIn ? (
        <Reauthenticate onCancel={cancel} />
      ) : (
        <Confirm onConfirmed={confirmed} onCancel={cancel} />
      )}
    </Dialog>
  )
}
