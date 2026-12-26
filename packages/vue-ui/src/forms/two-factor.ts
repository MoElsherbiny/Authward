import {
  type TwoFactorData,
  type TwoFactorFlow,
  twoFactorFlow,
  twoFactorView,
} from '@authward/ui-core'
import { type DefineSetupFnComponent, h, type Ref, ref, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, LinkButton, ResendButton } from '../primitives'
import { useDone, useFlowState } from '../use-flow'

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

type Translate = (key: string) => string

function codeField(
  t: Translate,
  flow: TwoFactorFlow,
  state: ReturnType<TwoFactorFlow['get']>,
  method: string,
): VNodeChild {
  return h(Field, {
    key: method,
    label: t(`methods.${method}`),
    value: state.values.code,
    onChange: (value: string) => flow.setField('code', value),
    error: state.fieldErrors.code,
    autoComplete: 'one-time-code',
    inputMode: method === 'backup-code' ? 'text' : 'numeric',
    maxLength: 40,
    code: true,
    autoFocus: true,
  })
}

const trustBox = (label: string, trust: Ref<boolean>): VNodeChild =>
  h('label', { class: 'ag-check' }, [
    h('input', {
      type: 'checkbox',
      checked: trust.value,
      onChange: (event: Event) => {
        trust.value = (event.target as HTMLInputElement).checked
      },
    }),
    label,
  ])

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
export const TwoFactor: DefineSetupFnComponent<TwoFactorProps> = defineScreen<TwoFactorProps>(
  (props) => {
    const ui = useAuthUI()
    const { client, passkey } = ui.value
    const flow = twoFactorFlow(client, { challenge: props.challenge, passkey: passkey.signIn })
    const state = useFlowState(flow)
    const trust = ref(false)
    useDone(state, () => props.onSignedIn?.())
    const back = (): VNodeChild => {
      const { t, links } = ui.value
      const label = t('actions.back')
      return props.onCancel
        ? h(LinkButton, { label, onClick: () => props.onCancel?.() })
        : h(NavLink, { href: links.signIn, label })
    }
    return () => {
      const { t, features } = ui.value
      const current = state.value
      if (current.step === 'done') return h(Card, { title: t('titles.done'), step: 'done' })
      const view = twoFactorView(current.data ?? props.challenge, {
        canUsePasskey: passkey.signIn !== undefined,
        trustDeviceDays: features.trustDeviceDays,
        offerTrustDevice: props.offerTrustDevice,
      })
      const { method, passkeyOnly, trustDays } = view
      const busy = current.status === 'submitting'
      const submit = (): void => void (passkeyOnly ? flow.passkey() : flow.submit(trust.value))
      const card = { title: t('titles.twoFactor'), subtitle: t(`hints.${method}`) }
      return h(Card, { ...card, step: 'two-factor' }, () =>
        h(Form, { onSubmit: submit }, () => [
          h(Messages, { error: current.error, notice: current.notice }),
          ...(passkeyOnly ? [] : [codeField(t, flow, current, method)]),
          trustDays > 0 ? trustBox(t('labels.trustDevice', { count: trustDays }), trust) : null,
          h(Button, { busy }, () => t(passkeyOnly ? 'actions.usePasskey' : 'actions.verify')),
          view.sends
            ? h(ResendButton, {
                resendIn: current.resendIn,
                busy,
                onSend: () => void flow.sendCode(),
              })
            : null,
          ...view.others.map((other) =>
            h(LinkButton, {
              key: other,
              label: t(`methods.${other}`),
              onClick: () => void flow.switchMethod(other),
            }),
          ),
          back(),
        ]),
      )
    }
  },
  {
    name: 'TwoFactor',
    props: ['challenge', 'onSignedIn', 'onCancel', 'offerTrustDevice'],
    settings: (props) => [props.challenge],
  },
)
