import { acceptInvitationFlow } from '@authward/ui-core'
import { type ReactNode, useEffect } from 'react'
import { useAuthUI } from '../context'
import { roleLabel } from '../org-parts'
import { Button, Card, Messages, NavLink, Stack } from '../primitives'
import { LoadingCard, RetryCard, SignInFirst } from '../request-parts'
import { useFlowInstance, useFlowState } from '../use-flow'

/** Settings for {@link AcceptInvitation}. */
export interface AcceptInvitationProps {
  /** The id from the invitation link. A malformed id shows "doesn't work" with no request. */
  readonly invitationId: string | null | undefined
  /** Where "Continue" goes after joining. Only same-site paths and https links are kept. */
  readonly continueURL?: string | undefined
  /** Runs after the invitation is accepted. */
  readonly onAccepted?: (() => void) | undefined
}

/**
 * Shows who invited the user and to which organization, then accepts or declines. The
 * server only accepts an invitation that is pending and was sent to the signed-in email.
 * Someone who isn't signed in gets links to sign in or up first.
 */
export function AcceptInvitation(props: AcceptInvitationProps): ReactNode {
  const { client, t, links } = useAuthUI()
  const { invitationId } = props
  const flow = useFlowInstance(() => acceptInvitationFlow(client, { invitationId }), invitationId)
  const state = useFlowState(flow)
  useEffect(() => {
    void flow.load()
  }, [flow])
  const data = state.data
  if (state.step === 'sign-in') {
    return <SignInFirst title={t('titles.invitation')} hint={t('hints.invitationSignIn')} />
  }
  if (state.step === 'invalid') {
    return (
      <Card
        title={t('titles.invitationInvalid')}
        subtitle={t('hints.invitationInvalid')}
        step="invalid"
      >
        <NavLink href={links.reauthenticate} label={t('actions.otherAccount')} />
      </Card>
    )
  }
  if (state.step === 'error') {
    return <RetryCard error={state.error} onRetry={() => void flow.load()} />
  }
  if (state.step === 'loading' || !data) return <LoadingCard title={t('titles.invitation')} />
  if (state.step === 'accepted' || state.step === 'rejected') {
    const accepted = state.step === 'accepted'
    const title = accepted
      ? t('titles.invitationAccepted', { organization: data.organizationName })
      : t('titles.invitationDeclined')
    return (
      <Card title={title} step={state.step}>
        {accepted ? <NavLink href={props.continueURL} label={t('actions.continue')} /> : null}
      </Card>
    )
  }
  const values = {
    organization: data.organizationName,
    role: roleLabel(t, data.role),
    inviter: data.inviterEmail ?? '',
  }
  const busy = state.status === 'submitting'
  return (
    <Card
      title={t('titles.invitation')}
      subtitle={t(data.inviterEmail ? 'hints.invitation' : 'hints.invitationNoInviter', values)}
      step="ready"
    >
      <Stack>
        <Messages error={state.error} notice={null} />
        {state.error?.code === 'EMAIL_NOT_VERIFIED' ? (
          <NavLink href={links.verifyEmail} label={t('actions.resendVerification')} />
        ) : null}
        <span className="ag-row">
          <Button
            type="button"
            busy={busy}
            onClick={() => void flow.accept().then((done) => done && props.onAccepted?.())}
          >
            {t('actions.accept')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void flow.reject()}
          >
            {t('actions.decline')}
          </Button>
        </span>
      </Stack>
    </Card>
  )
}
