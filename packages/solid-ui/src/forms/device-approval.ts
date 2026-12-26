import { type AuthUIValue, type DeviceRequestData, deviceApprovalFlow } from '@authward/ui-core'
import h from '@solidjs/h'
import { createMemo, type Element as SolidElement, untrack } from 'solid-js'
import { keyed, switching, useAuthUI } from '../context'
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

function DeviceApprovalScreen(props: DeviceApprovalProps): SolidElement {
  const ui = useAuthUI()
  const flow = deviceApprovalFlow(untrack(ui).client, { userCode: props.userCode })
  const state = useFlowState(flow)
  const step = createMemo(() => state().step)
  const t: AuthUIValue['t'] = (key, values) => ui().t(key, values)
  const busy = (): boolean => state().status === 'submitting'
  const messages = (): unknown => h(Messages, { error: () => state().error, notice: null })
  const review = (data: DeviceRequestData): unknown => {
    const subtitle = (): string => t('hints.deviceReview', { app: data.clientName })
    return h(Card, { title: () => t('titles.deviceReview'), subtitle, step: 'review' }, () =>
      h(Stack, {}, [
        messages(),
        () =>
          details([
            [t('labels.deviceCode'), data.userCode],
            [t('labels.requestedAt'), formatDate(ui().locale.code, data.requestedAt)],
            [t('labels.ipAddress'), data.ipAddress],
            [t('labels.program'), data.program],
          ]),
        h(Button, { type: 'button', busy, onClick: (_event: unknown) => void flow.approve() }, () =>
          t('actions.approveDevice'),
        ),
        h(
          Button,
          {
            type: 'button',
            variant: 'secondary',
            disabled: busy,
            onClick: (_event: unknown) => void flow.deny(),
          },
          () => t('actions.denyDevice'),
        ),
      ]),
    )
  }
  const codeForm = (): unknown =>
    h(
      Card,
      { title: () => t('titles.device'), subtitle: () => t('hints.device'), step: 'code' },
      () =>
        h(Form, { onSubmit: (_event: unknown) => void flow.submitCode() }, [
          messages(),
          h(Field, {
            label: () => t('labels.deviceCode'),
            name: 'user-code',
            autoComplete: 'off',
            maxLength: 40,
            code: true,
            value: () => state().values.userCode,
            onChange: (value: string) => flow.setField('userCode', value),
            error: () => state().fieldErrors.userCode,
          }),
          h(Button, { busy }, () => t('actions.continue')),
        ]),
    )
  return switching(() => {
    const now = step()
    const { data } = untrack(state)
    if (now === 'sign-in') return signInFirst(ui, () => t('titles.device'))
    if (now === 'review' && data) return review(data)
    if (now === 'approved' || now === 'denied') {
      const yes = now === 'approved'
      return h(Card, {
        title: () => t(yes ? 'titles.deviceApproved' : 'titles.deviceDenied'),
        subtitle: () => t(yes ? 'hints.deviceApproved' : 'hints.deviceDenied'),
        step: now,
      })
    }
    return codeForm()
  })
}

/**
 * Lets a signed-in person sign in another device, such as a TV or a terminal, with the code
 * it shows. It says which app asked, when and from where before they decide.
 */
export const DeviceApproval: (props: DeviceApprovalProps) => SolidElement = keyed(
  DeviceApprovalScreen,
  (props) => [props.userCode],
)
