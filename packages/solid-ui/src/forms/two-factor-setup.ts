import {
  type AuthUIValue,
  type SetupMethod,
  type TwoFactorSetupFlow,
  twoFactorSetupFlow,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { type Accessor, createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, useAuthUI } from '../context'
import { Messages } from '../messages'
import { CopyButton } from '../org-parts'
import { Button, Card, Field, Form, PasswordField } from '../primitives'
import { useFlowState } from '../use-flow'

/** Settings for {@link TwoFactorSetup}. */
export interface TwoFactorSetupProps {
  /** Whether two-step verification is already on for this user. */
  readonly enabled: boolean
  /** Ask for the password first. Default: unless the server said the user has none. */
  readonly requirePassword?: boolean | undefined
  /** The method to turn on. Default: an authenticator app (`totp`). */
  readonly method?: SetupMethod | undefined
  /**
   * Draws the QR code for the `otpauth://` link with the library of your choice.
   * Without it, people type the setup key shown under the heading.
   */
  readonly renderQr?: ((uri: string) => unknown) | undefined
}

type State = Accessor<ReturnType<TwoFactorSetupFlow['get']>>
type T = (key: string, values?: Readonly<Record<string, string | number>>) => string
type Ui = Accessor<AuthUIValue>

const PASSWORD_STEPS = new Set(['enable', 'disable', 'regenerate'])
const TITLES: Readonly<Record<string, string>> = { backup: 'backupCodes', scan: 'scan' }
const HINTS: Readonly<Record<string, string>> = {
  backup: 'hints.backupCodes',
  scan: 'hints.scan',
  enable: 'hints.confirmPassword',
  disable: 'hints.confirmPassword',
  regenerate: 'hints.confirmPassword',
}

function cancel(t: T, flow: TwoFactorSetupFlow): unknown {
  return h(
    Button,
    { type: 'button', variant: 'secondary', onClick: (_event: unknown) => flow.cancel() },
    () => t('actions.cancel'),
  )
}

function scanForm(ui: Ui, flow: TwoFactorSetupFlow, state: State, props: TwoFactorSetupProps) {
  const t: T = (key) => ui().t(key)
  const { totpURI: uri, secret, digits = 6 } = untrack(state).data ?? {}
  return h(Form, { onSubmit: (_event: unknown) => void flow.confirm() }, [
    h(Messages, { error: () => state().error, notice: null }),
    uri && props.renderQr ? props.renderQr(uri) : null,
    secret
      ? h('p', { class: () => ui().cx('hint') }, [
          `${t('labels.manualKey')}: `,
          h('span', { class: 'ag-secret' }, secret),
        ])
      : null,
    h(Field, {
      label: () => t('labels.code'),
      name: 'code',
      autoComplete: 'one-time-code',
      inputMode: 'numeric',
      code: true,
      maxLength: digits,
      autoFocus: true,
      value: () => state().values.code,
      onChange: (value: string) => flow.setField('code', value),
      error: () => state().fieldErrors.code,
    }),
    h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.verify')),
    cancel(t, flow),
  ])
}

function passwordForm(t: T, flow: TwoFactorSetupFlow, state: State): unknown {
  return h(Form, { onSubmit: (_event: unknown) => void flow.submitPassword() }, [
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
    h(Button, { busy: () => state().status === 'submitting' }, () => t('actions.continue')),
    cancel(t, flow),
  ])
}

function overview(ui: Ui, flow: TwoFactorSetupFlow, state: State, method?: SetupMethod): unknown {
  const t: T = (key) => ui().t(key)
  const busy = (): boolean => state().status === 'submitting'
  const on = untrack(state).step === 'on'
  const button = (variant: 'primary' | 'secondary' | 'danger', label: string, go: () => void) =>
    h(
      Button,
      {
        type: 'button',
        variant,
        busy: () => variant !== 'danger' && busy(),
        disabled: busy,
        onClick: (_event: unknown) => go(),
      },
      () => t(label),
    )
  return h('div', { class: () => ui().cx('form') }, [
    h(Messages, { error: () => state().error, notice: () => state().notice }),
    h('p', { class: 'ag-row' }, [
      h('span', { class: () => ui().cx('label') }, () => t('titles.twoFactorSetup')),
      h('span', { class: 'ag-badge' }, () => t(on ? 'labels.twoFactorOn' : 'labels.twoFactorOff')),
    ]),
    on
      ? [
          button('secondary', 'actions.regenerateCodes', () => flow.start('regenerate')),
          button('danger', 'actions.disableTwoFactor', () => flow.start('disable')),
        ]
      : button('primary', 'actions.enableTwoFactor', () => flow.start('enable', method)),
  ])
}

function backupCodes(ui: Ui, flow: TwoFactorSetupFlow, state: State): unknown {
  const t: T = (key) => ui().t(key)
  const codes = untrack(state).data?.backupCodes ?? []
  return h('div', { class: () => ui().cx('form') }, [
    h(
      'ul',
      { class: 'ag-codes', 'aria-label': t('titles.backupCodes') },
      codes.map((value) => h('li', {}, value)),
    ),
    h(CopyButton, { text: codes.join('\n') }),
    h(Button, { type: 'button', onClick: (_event: unknown) => flow.finish() }, () =>
      t('actions.done'),
    ),
  ])
}

function TwoFactorSetupScreen(props: TwoFactorSetupProps): SolidElement {
  const ui = useAuthUI()
  const { client, features } = untrack(ui)
  const requirePassword = props.requirePassword ?? features.hasPassword !== false
  const flow = twoFactorSetupFlow(client, { enabled: props.enabled, requirePassword })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const t: T = (key, values) => ui().t(key, values)
  const title = (): string => t(`titles.${TITLES[step()] ?? 'twoFactorSetup'}`)
  const subtitle = (): string | undefined => {
    const hint = HINTS[step()]
    return hint ? t(hint, { digits: state().data?.digits ?? 6 }) : undefined
  }
  return h(Card, { title, subtitle, step }, () => {
    const now = step()
    if (now === 'backup') return backupCodes(ui, flow, state)
    if (now === 'scan') return scanForm(ui, flow, state, props)
    if (PASSWORD_STEPS.has(now)) return passwordForm(t, flow, state)
    return overview(ui, flow, state, props.method)
  }) as unknown as SolidElement
}

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
export const TwoFactorSetup: (props: TwoFactorSetupProps) => SolidElement = keyed(
  TwoFactorSetupScreen,
  (props, ui) => [props.enabled, props.requirePassword ?? ui.features.hasPassword !== false],
)
