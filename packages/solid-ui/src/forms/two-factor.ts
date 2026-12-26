import {
  type TwoFactorData,
  type TwoFactorFlow,
  type TwoFactorView,
  twoFactorFlow,
  twoFactorView,
} from '@authward/ui-core'
import h from '@solidjs/h'
import {
  type Accessor,
  createMemo,
  createSignal,
  type Element as SolidElement,
  untrack,
} from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages, NavLink } from '../messages'
import { Button, Card, Field, Form, LinkButton, ResendButton } from '../primitives'
import { useDone, useFlowState } from '../use-flow'

/** Settings for {@link TwoFactor}. */
export interface TwoFactorProps {
  /** The step to finish: a sign-in flow's `data`, or `route.challenge` after a redirect. */
  readonly challenge: TwoFactorData
  /** Runs once the user is signed in, such as to navigate away. */
  readonly onSignedIn?: ((event?: unknown) => void) | undefined
  /** Goes back to the first step. Without it, a link to the sign-in page shows. */
  readonly onCancel?: ((event?: unknown) => void) | undefined
  /** Offer "trust this device". Default: when the server can remember devices. */
  readonly offerTrustDevice?: boolean | undefined
}

type State = Accessor<ReturnType<TwoFactorFlow['get']>>
type T = (key: string, values?: Readonly<Record<string, string | number>>) => string

const codeField = (t: T, flow: TwoFactorFlow, state: State, method: string): unknown =>
  h(Field, {
    label: () => t(`methods.${method}`),
    value: () => state().values.code,
    onChange: (value: string) => flow.setField('code', value),
    error: () => state().fieldErrors.code,
    autoComplete: 'one-time-code',
    inputMode: method === 'backup-code' ? 'text' : 'numeric',
    maxLength: 40,
    code: true,
    autoFocus: true,
  })

function TwoFactorScreen(props: TwoFactorProps): SolidElement {
  const ui = useAuthUI()
  const { client, passkey } = untrack(ui)
  const flow = twoFactorFlow(client, { challenge: props.challenge, passkey: passkey.signIn })
  const state = useFlowState(flow)
  const [trust, setTrust] = createSignal(false)
  const step = createMemo(() => state().step)
  const t: T = (key, values) => ui().t(key, values)
  useDone(step, () => props.onSignedIn?.(undefined))
  const view = createMemo<TwoFactorView>(() =>
    twoFactorView(state().data ?? props.challenge, {
      canUsePasskey: passkey.signIn !== undefined,
      trustDeviceDays: ui().features.trustDeviceDays,
      offerTrustDevice: props.offerTrustDevice,
    }),
  )
  const method = createMemo(() => view().method)
  const busy = (): boolean => state().status === 'submitting'
  const submit = (): void => void (view().passkeyOnly ? flow.passkey() : flow.submit(trust()))
  const trustBox = (): unknown =>
    h('label', { class: 'ag-check' }, [
      h('input', {
        type: 'checkbox',
        checked: () => trust(),
        onChange: (event: Event) => setTrust((event.target as HTMLInputElement).checked),
      }),
      () => t('labels.trustDevice', { count: view().trustDays }),
    ])
  const form = (): unknown =>
    h(Form, { onSubmit: (_event: unknown) => submit() }, [
      h(Messages, { error: () => state().error, notice: () => state().notice }),
      () => (method() === 'passkey' ? null : codeField(t, flow, state, method())),
      () => (view().trustDays > 0 ? trustBox() : null),
      h(Button, { busy }, () => t(view().passkeyOnly ? 'actions.usePasskey' : 'actions.verify')),
      () =>
        view().sends
          ? h(ResendButton, {
              resendIn: () => state().resendIn,
              busy,
              onSend: (_event: unknown) => void flow.sendCode(),
            })
          : null,
      () =>
        view().others.map((other) =>
          h(LinkButton, {
            label: t(`methods.${other}`),
            onClick: (_event: unknown) => void flow.switchMethod(other),
          }),
        ),
      props.onCancel
        ? h(LinkButton, {
            label: () => t('actions.back'),
            onClick: (_event: unknown) => props.onCancel?.(undefined),
          })
        : h(NavLink, { href: () => ui().links.signIn, label: () => t('actions.back') }),
    ])
  const done = (): boolean => step() === 'done'
  return h(
    Card,
    {
      title: () => t(done() ? 'titles.done' : 'titles.twoFactor'),
      subtitle: () => (done() ? undefined : t(`hints.${method()}`)),
      step,
    },
    () => (done() ? null : form()),
  ) as unknown as SolidElement
}

/** The second step of a sign-in: an app code, a sent code, a passkey or a backup code. */
export const TwoFactor: (props: TwoFactorProps) => SolidElement = keyed(
  TwoFactorScreen,
  (props) => [props.challenge],
)
