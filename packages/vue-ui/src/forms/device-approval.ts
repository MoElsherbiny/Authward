import { deviceApprovalFlow } from '@authward/ui-core'
import { type DefineSetupFnComponent, h } from 'vue'
import { defineScreen, useAuthUI } from '../context'
import { formatDate } from '../list-parts'
import { Messages } from '../messages'
import { Button, Card, Field, Form, Stack } from '../primitives'
import { details, signInFirst } from '../request-parts'
import { useFlowState } from '../use-flow'

/** Settings for {@link DeviceApproval}. */
export interface DeviceApprovalProps {
  /** The value of `?user_code=`. It fills the field in; the person still confirms it. */
  readonly userCode?: string | null | undefined
}

/**
 * Lets a signed-in person sign in another device, such as a TV or a terminal, with the code
 * it shows. It says which app asked, when and from where before they decide.
 */
export const DeviceApproval: DefineSetupFnComponent<DeviceApprovalProps> =
  defineScreen<DeviceApprovalProps>(
    ({ userCode }) => {
      const ui = useAuthUI()
      const flow = deviceApprovalFlow(ui.value.client, { userCode })
      const state = useFlowState(flow)
      return () => {
        const { t, locale } = ui.value
        const current = state.value
        const { step, data } = current
        const busy = current.status === 'submitting'
        if (step === 'sign-in') return signInFirst(ui.value, t('titles.device'))
        if (step === 'approved' || step === 'denied') {
          const yes = step === 'approved'
          return h(Card, {
            title: t(yes ? 'titles.deviceApproved' : 'titles.deviceDenied'),
            subtitle: t(yes ? 'hints.deviceApproved' : 'hints.deviceDenied'),
            step,
          })
        }
        if (step === 'review' && data) {
          const subtitle = t('hints.deviceReview', { app: data.clientName })
          return h(Card, { title: t('titles.deviceReview'), subtitle, step }, () =>
            h(Stack, null, () => [
              h(Messages, { error: current.error, notice: null }),
              details([
                [t('labels.deviceCode'), data.userCode],
                [t('labels.requestedAt'), formatDate(locale.code, data.requestedAt)],
                [t('labels.ipAddress'), data.ipAddress],
                [t('labels.program'), data.program],
              ]),
              h(Button, { type: 'button', busy, onClick: () => void flow.approve() }, () =>
                t('actions.approveDevice'),
              ),
              h(
                Button,
                {
                  type: 'button',
                  variant: 'secondary',
                  disabled: busy,
                  onClick: () => void flow.deny(),
                },
                () => t('actions.denyDevice'),
              ),
            ]),
          )
        }
        return h(
          Card,
          { title: t('titles.device'), subtitle: t('hints.device'), step: 'code' },
          () =>
            h(Form, { onSubmit: () => void flow.submitCode() }, () => [
              h(Messages, { error: current.error, notice: null }),
              h(Field, {
                label: t('labels.deviceCode'),
                name: 'user-code',
                autoComplete: 'off',
                maxLength: 40,
                code: true,
                value: current.values.userCode,
                onChange: (value: string) => flow.setField('userCode', value),
                error: current.fieldErrors.userCode,
              }),
              h(Button, { busy }, () => t('actions.continue')),
            ]),
        )
      }
    },
    { name: 'DeviceApproval', props: ['userCode'], settings: ({ userCode }) => [userCode] },
  )
