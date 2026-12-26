import { canConfirmPassword, confirmPasswordFlow, stepUpFlow } from '@authward/ui-core'
import {
  type DefineSetupFnComponent,
  defineComponent,
  h,
  onBeforeUnmount,
  onMounted,
  onScopeDispose,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, PasswordField, ResendButton, Stack } from '../primitives'
import { useDone, useFlowState } from '../use-flow'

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
export const StepUp: DefineSetupFnComponent<StepUpProps> = defineScreen<StepUpProps>(
  (props) => {
    const ui = useAuthUI()
    const { client, passkey, features } = ui.value
    const flow = stepUpFlow(client, { passkey: passkey.signIn })
    const state = useFlowState(flow)
    useDone(state, () => props.onConfirmed())
    return () => {
      const { t } = ui.value
      const current = state.value
      const busy = current.status === 'submitting'
      const card = { title: t('titles.stepUp'), subtitle: t('hints.stepUp'), step: 'step-up' }
      const send = (label: string, channel: 'email-otp' | 'sms') =>
        h(ResendButton, {
          label,
          resendIn: current.resendIn,
          busy,
          onSend: () => void flow.sendCode(channel),
        })
      const plain = { type: 'button', variant: 'secondary' } as const
      return h(Card, card, () =>
        h(Form, { onSubmit: () => void flow.submit() }, () => [
          h(Messages, { error: current.error, notice: current.notice }),
          h(Field, {
            label: t('labels.code'),
            value: current.values.code,
            onChange: (value: string) => flow.setField('code', value),
            error: current.fieldErrors.code,
            autoComplete: 'one-time-code',
            inputMode: 'text',
            maxLength: 40,
            code: true,
            autoFocus: true,
          }),
          h(Button, { busy }, () => t('actions.confirm')),
          send(t('actions.sendEmailCode'), 'email-otp'),
          features.phoneCode ? send(t('actions.sendTextCode'), 'sms') : null,
          features.passkey && passkey.signIn
            ? h(Button, { ...plain, disabled: busy, onClick: () => void flow.passkey() }, () =>
                t('actions.usePasskey'),
              )
            : null,
          h(Button, { ...plain, onClick: () => props.onCancel() }, () => t('actions.cancel')),
        ]),
      )
    }
  },
  { name: 'StepUp', props: ['onConfirmed', 'onCancel'] },
)

const Dialog = defineComponent(
  (props: { readonly label: string; readonly onClose: () => void }, { slots }) => {
    const ui = useAuthUI()
    const element = ref<HTMLDialogElement | null>(null)
    onMounted(() => element.value?.showModal?.())
    // Closed before it goes away, so the browser gives focus back to where it was.
    onBeforeUnmount(() => element.value?.close?.())
    return () =>
      h(
        'dialog',
        {
          ref: element,
          class: ui.value.cx('dialog'),
          'aria-label': props.label,
          onCancel: (event: Event) => {
            event.preventDefault()
            props.onClose()
          },
        },
        slots.default?.(),
      )
  },
  { name: 'AgDialog', props: ['label', 'onClose'] },
)

/** Asks for the password again, with a link to sign in some other way. */
const ConfirmPassword: DefineSetupFnComponent<StepUpProps> = defineScreen<StepUpProps>(
  (props) => {
    const ui = useAuthUI()
    const flow = confirmPasswordFlow(ui.value.client)
    const state = useFlowState(flow)
    useDone(state, () => props.onConfirmed())
    return () => {
      const { t, links } = ui.value
      const { status, error, values, fieldErrors } = state.value
      const card = { title: t('titles.stepUp'), subtitle: t('hints.confirmPassword') }
      return h(Card, { ...card, step: 'confirm-password' }, () =>
        h(Form, { onSubmit: () => void flow.submit() }, () => [
          h(Messages, { error, notice: null }),
          h(PasswordField, {
            label: t('labels.password'),
            name: 'password',
            autoComplete: 'current-password',
            autoFocus: true,
            value: values.password,
            onChange: (value: string) => flow.setField('password', value),
            error: fieldErrors.password,
          }),
          h(Button, { busy: status === 'submitting' }, () => t('actions.confirm')),
          h(NavLink, { href: links.reauthenticate ?? links.signIn, label: t('actions.signIn') }),
          h(Button, { type: 'button', variant: 'secondary', onClick: () => props.onCancel() }, () =>
            t('actions.cancel'),
          ),
        ]),
      )
    }
  },
  { name: 'AgConfirmPassword', props: ['onConfirmed', 'onCancel'], settings: () => [] },
)

/** The prompt the provider shows while a call waits for a confirmation. */
export const StepUpPrompt: DefineSetupFnComponent<Record<never, never>> = defineComponent(
  () => {
    const ui = useAuthUI()
    const wanted = shallowRef(ui.value.stepUp.need.get())
    let stop = (): void => {}
    watch(
      () => ui.value.stepUp,
      ({ need }) => {
        stop()
        wanted.value = need.get()
        stop = need.subscribe((next) => {
          wanted.value = next
        })
      },
      { immediate: true },
    )
    onScopeDispose(() => stop())
    return () => {
      const { t, links, stepUp, features } = ui.value
      const { confirmed, cancel } = stepUp
      if (!wanted.value) return null
      const code = wanted.value === 'code'
      if (code || canConfirmPassword(features)) {
        return h(Dialog, { label: t('titles.stepUp'), onClose: cancel }, () =>
          h(code ? StepUp : ConfirmPassword, { onConfirmed: confirmed, onCancel: cancel }),
        )
      }
      const title = t('titles.reauthenticate')
      // The last sign-in is too old: a link to sign in again and come back.
      return h(Dialog, { label: title, onClose: cancel }, () =>
        h(Card, { title, subtitle: t('hints.reauthenticate'), step: 'sign-in' }, () =>
          h(Stack, null, () => [
            h(NavLink, { href: links.reauthenticate ?? links.signIn, label: t('actions.signIn') }),
            h(Button, { type: 'button', variant: 'secondary', onClick: cancel }, () =>
              t('actions.cancel'),
            ),
          ]),
        ),
      )
    }
  },
  { name: 'AgStepUpPrompt' },
)
