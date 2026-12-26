import { deviceApprovalFlow } from '@authward/ui-core'
import type { ReactNode } from 'react'
import { useAuthUI } from '../context'
import { formatDate } from '../list-parts'
import { Button, Card, Field, Form, Messages, Stack } from '../primitives'
import { Details, SignInFirst } from '../request-parts'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link DeviceApproval}. */
export interface DeviceApprovalProps {
  /** The value of `?user_code=`. It fills the field in; the person still confirms it. */
  readonly userCode?: string | null | undefined
}

/**
 * Lets a signed-in person sign in another device, such as a TV or a terminal, with the code
 * it shows. It says which app asked, when and from where before they decide.
 */
export function DeviceApproval(props: DeviceApprovalProps): ReactNode {
  const { client, t, locale } = useAuthUI()
  const { userCode } = props
  const flow = useFlowInstance(() => deviceApprovalFlow(client, { userCode }), userCode)
  const state = useFlowState(flow)
  const busy = state.status === 'submitting'
  const { data } = state
  if (state.step === 'sign-in') return <SignInFirst title={t('titles.device')} />
  if (state.step === 'approved' || state.step === 'denied') {
    const yes = state.step === 'approved'
    return (
      <Card
        title={t(yes ? 'titles.deviceApproved' : 'titles.deviceDenied')}
        subtitle={t(yes ? 'hints.deviceApproved' : 'hints.deviceDenied')}
        step={state.step}
      />
    )
  }
  if (state.step === 'review' && data) {
    return (
      <Card
        title={t('titles.deviceReview')}
        subtitle={t('hints.deviceReview', { app: data.clientName })}
        step="review"
      >
        <Stack>
          <Messages error={state.error} notice={null} />
          <Details
            rows={[
              [t('labels.deviceCode'), data.userCode],
              [t('labels.requestedAt'), formatDate(locale.code, data.requestedAt)],
              [t('labels.ipAddress'), data.ipAddress],
              [t('labels.program'), data.program],
            ]}
          />
          <Button type="button" busy={busy} onClick={() => void flow.approve()}>
            {t('actions.approveDevice')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void flow.deny()}
          >
            {t('actions.denyDevice')}
          </Button>
        </Stack>
      </Card>
    )
  }
  return (
    <Card title={t('titles.device')} subtitle={t('hints.device')} step="code">
      <Form onSubmit={() => void flow.submitCode()}>
        <Messages error={state.error} notice={null} />
        <Field
          label={t('labels.deviceCode')}
          name="user-code"
          autoComplete="off"
          maxLength={40}
          code
          value={state.values.userCode}
          onChange={(value) => flow.setField('userCode', value)}
          error={state.fieldErrors.userCode}
        />
        <Button busy={busy}>{t('actions.continue')}</Button>
      </Form>
    </Card>
  )
}
