import { canConfirmPassword, confirmPasswordFlow, stepUpFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import {
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  onSettled,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { switching, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, PasswordField, ResendButton, Stack } from '../primitives'
import { useDone, useFlowState } from '../use-flow'

/** Settings for {@link StepUp}. */
export interface StepUpProps {
  /** Runs once the person confirmed it's them. */
  readonly onConfirmed: (event?: unknown) => void
  readonly onCancel: (event?: unknown) => void
}

/**
 * Asks for the second factor again before a sensitive change. `AuthUIProvider` shows it by
 * itself when the server wants a confirmation, so place it only on a page of your own.
 */
export function StepUp(props: StepUpProps): SolidElement {
  const ui = useAuthUI()
  const { client, passkey, features } = untrack(ui)
  const flow = stepUpFlow(client, { passkey: passkey.signIn })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  useDone(step, () => props.onConfirmed(undefined))
  const t = (key: string): string => ui().t(key)
  const busy = (): boolean => state().status === 'submitting'
  const send = (label: string, channel: 'email-otp' | 'sms'): unknown =>
    h(ResendButton, {
      label: () => t(label),
      resendIn: () => state().resendIn,
      busy,
      onSend: (_event: unknown) => void flow.sendCode(channel),
    })
  const plain = { type: 'button', variant: 'secondary' } as const
  return h(
    Card,
    { title: () => t('titles.stepUp'), subtitle: () => t('hints.stepUp'), step: 'step-up' },
    () =>
      h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
        h(Messages, { error: () => state().error, notice: () => state().notice }),
        h(Field, {
          label: () => t('labels.code'),
          value: () => state().values.code,
          onChange: (value: string) => flow.setField('code', value),
          error: () => state().fieldErrors.code,
          autoComplete: 'one-time-code',
          inputMode: 'text',
          maxLength: 40,
          code: true,
          autoFocus: true,
        }),
        h(Button, { busy }, () => t('actions.confirm')),
        send('actions.sendEmailCode', 'email-otp'),
        features.phoneCode ? send('actions.sendTextCode', 'sms') : null,
        features.passkey && passkey.signIn
          ? h(
              Button,
              { ...plain, disabled: busy, onClick: (_event: unknown) => void flow.passkey() },
              () => t('actions.usePasskey'),
            )
          : null,
        h(Button, { ...plain, onClick: (_event: unknown) => props.onCancel(undefined) }, () =>
          t('actions.cancel'),
        ),
      ]),
  ) as unknown as SolidElement
}

/** Asks for the password again, with a link to sign in some other way. */
function ConfirmPassword(props: StepUpProps): SolidElement {
  const ui = useAuthUI()
  const flow = confirmPasswordFlow(untrack(ui).client)
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  useDone(step, () => props.onConfirmed(undefined))
  const t = (key: string): string => ui().t(key)
  return h(
    Card,
    {
      title: () => t('titles.stepUp'),
      subtitle: () => t('hints.confirmPassword'),
      step: 'confirm-password',
    },
    () =>
      h(Form, { onSubmit: (_event: unknown) => void flow.submit() }, [
        h(Messages, { error: () => state().error, notice: null }),
        h(PasswordField, {
          label: () => t('labels.password'),
          name: 'password',
          autoComplete: 'current-password',
          autoFocus: true,
          value: () => state().values.password,
          onChange: (value: string) => flow.setField('password', value),
          error: () => state().fieldErrors.password,
        }),
        h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.confirm')),
        h(NavLink, {
          href: () => ui().links.reauthenticate ?? ui().links.signIn,
          label: () => t('actions.signIn'),
        }),
        h(
          Button,
          {
            type: 'button',
            variant: 'secondary',
            onClick: (_event: unknown) => props.onCancel(undefined),
          },
          () => t('actions.cancel'),
        ),
      ]),
  ) as unknown as SolidElement
}

interface DialogProps {
  readonly label: string
  readonly onClose: (event?: unknown) => void
  readonly children?: SolidElement | undefined
}

function Dialog(props: DialogProps): SolidElement {
  const ui = useAuthUI()
  let element: HTMLDialogElement | undefined
  onSettled(() => element?.showModal?.())
  // Closed before it goes away, so the browser gives focus back to where it was.
  onCleanup(() => element?.close?.())
  return h(
    'dialog',
    {
      ref: (el: HTMLDialogElement) => {
        element = el
      },
      class: () => ui().cx('dialog'),
      'aria-label': () => props.label,
      onCancel: (event: Event) => {
        event.preventDefault()
        props.onClose(event)
      },
    },
    () => props.children,
  ) as unknown as SolidElement
}

/** The prompt the provider shows while a call waits for a confirmation. */
export function StepUpPrompt(): SolidElement {
  const ui = useAuthUI()
  const gate = createMemo(() => ui().stepUp)
  const [wanted, setWanted] = createSignal(untrack(gate).need.get())
  createEffect(gate, ({ need }) => {
    setWanted(need.get())
    return need.subscribe((next) => setWanted(next))
  })
  const t = (key: string): string => ui().t(key)
  const cancel = (_event: unknown): void => untrack(gate).cancel()
  const signInAgain = (): unknown =>
    h(
      Card,
      {
        title: () => t('titles.reauthenticate'),
        subtitle: () => t('hints.reauthenticate'),
        step: 'sign-in',
      },
      () =>
        h(Stack, {}, [
          h(NavLink, {
            href: () => ui().links.reauthenticate ?? ui().links.signIn,
            label: () => t('actions.signIn'),
          }),
          h(Button, { type: 'button', variant: 'secondary', onClick: cancel }, () =>
            t('actions.cancel'),
          ),
        ]),
    )
  return switching(() => {
    const need = wanted()
    if (!need) return null
    const code = need === 'code'
    const ask = code || canConfirmPassword(untrack(ui).features)
    const label = (): string => t(ask ? 'titles.stepUp' : 'titles.reauthenticate')
    const onConfirmed = (_event: unknown): void => untrack(gate).confirmed()
    return h(Dialog, { label, onClose: cancel }, () =>
      ask ? h(code ? StepUp : ConfirmPassword, { onConfirmed, onCancel: cancel }) : signInAgain(),
    )
  })
}
