import { type SetupMethod, twoFactorSetupFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h, type VNodeChild } from 'vue'
import { defineScreen, useAuthUI } from '../context'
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
  readonly renderQr?: ((uri: string) => VNodeChild) | undefined
}

/**
 * Turns two-step verification on and off and makes new backup codes. Every change asks
 * for the password first, or for a second factor from people without one. The setup key and backup codes live only in memory and are
 * dropped as soon as the person leaves the step.
 */
export const TwoFactorSetup: DefineSetupFnComponent<TwoFactorSetupProps> =
  defineScreen<TwoFactorSetupProps>(
    (props) => {
      const ui = useAuthUI()
      const { client, features } = ui.value
      const requirePassword = props.requirePassword ?? features.hasPassword !== false
      const flow = twoFactorSetupFlow(client, { enabled: props.enabled, requirePassword })
      const state = useFlowState(flow)
      return () => {
        const { t } = ui.value
        const current = state.value
        const busy = current.status === 'submitting'
        const cancel = (): VNodeChild =>
          h(Button, { type: 'button', variant: 'secondary', onClick: () => flow.cancel() }, () =>
            t('actions.cancel'),
          )
        if (current.step === 'backup') {
          const codes = current.data?.backupCodes ?? []
          return h(
            Card,
            { title: t('titles.backupCodes'), subtitle: t('hints.backupCodes'), step: 'backup' },
            () =>
              h('div', { class: ui.value.cx('form') }, [
                h(
                  'ul',
                  { class: 'ag-codes', 'aria-label': t('titles.backupCodes') },
                  codes.map((value) => h('li', { key: value }, value)),
                ),
                h(CopyButton, { text: codes.join('\n') }),
                h(Button, { type: 'button', onClick: () => flow.finish() }, () =>
                  t('actions.done'),
                ),
              ]),
          )
        }
        if (current.step === 'scan') {
          const uri = current.data?.totpURI
          const secret = current.data?.secret
          const digits = current.data?.digits ?? 6
          const card = { title: t('titles.scan'), subtitle: t('hints.scan', { digits }) }
          return h(Card, { ...card, step: 'scan' }, () =>
            h(Form, { onSubmit: () => void flow.confirm() }, () => [
              h(Messages, { error: current.error, notice: null }),
              uri && props.renderQr ? props.renderQr(uri) : null,
              secret
                ? h('p', { class: ui.value.cx('hint') }, [
                    `${t('labels.manualKey')}: `,
                    h('span', { class: 'ag-secret' }, secret),
                  ])
                : null,
              h(Field, {
                label: t('labels.code'),
                name: 'code',
                autoComplete: 'one-time-code',
                inputMode: 'numeric',
                code: true,
                maxLength: digits,
                autoFocus: true,
                value: current.values.code,
                onChange: (value: string) => flow.setField('code', value),
                error: current.fieldErrors.code,
              }),
              h(Button, { busy }, () => t('actions.verify')),
              cancel(),
            ]),
          )
        }
        if (
          current.step === 'enable' ||
          current.step === 'disable' ||
          current.step === 'regenerate'
        ) {
          return h(
            Card,
            {
              title: t('titles.twoFactorSetup'),
              subtitle: t('hints.confirmPassword'),
              step: current.step,
            },
            () =>
              h(Form, { onSubmit: () => void flow.submitPassword() }, () => [
                h(Messages, { error: current.error, notice: null }),
                h(PasswordField, {
                  label: t('labels.password'),
                  name: 'password',
                  autoComplete: 'current-password',
                  autoFocus: true,
                  value: current.values.password,
                  onChange: (value: string) => flow.setField('password', value),
                  error: current.fieldErrors.password,
                }),
                h(Button, { busy }, () => t('actions.continue')),
                cancel(),
              ]),
          )
        }
        const on = current.step === 'on'
        return h(Card, { title: t('titles.twoFactorSetup'), step: current.step }, () =>
          h('div', { class: ui.value.cx('form') }, [
            h(Messages, { error: current.error, notice: current.notice }),
            h('p', { class: 'ag-row' }, [
              h('span', { class: ui.value.cx('label') }, t('titles.twoFactorSetup')),
              h(
                'span',
                { class: 'ag-badge' },
                t(on ? 'labels.twoFactorOn' : 'labels.twoFactorOff'),
              ),
            ]),
            ...(on
              ? [
                  h(
                    Button,
                    {
                      type: 'button',
                      variant: 'secondary',
                      busy,
                      onClick: () => flow.start('regenerate'),
                    },
                    () => t('actions.regenerateCodes'),
                  ),
                  h(
                    Button,
                    {
                      type: 'button',
                      variant: 'danger',
                      disabled: busy,
                      onClick: () => flow.start('disable'),
                    },
                    () => t('actions.disableTwoFactor'),
                  ),
                ]
              : [
                  h(
                    Button,
                    { type: 'button', busy, onClick: () => flow.start('enable', props.method) },
                    () => t('actions.enableTwoFactor'),
                  ),
                ]),
          ]),
        )
      }
    },
    {
      name: 'TwoFactorSetup',
      props: ['enabled', 'requirePassword', 'method', 'renderQr'],
      settings: (props, ui) => [
        props.enabled,
        props.requirePassword ?? ui.features.hasPassword !== false,
      ],
    },
  )
