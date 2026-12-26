<!-- @component
Shows who invited the user and to which organization, then accepts or declines. The server only accepts an invitation that is pending and was sent to the signed-in email.
-->
<script lang="ts">
import { acceptInvitationFlow, settingsKey } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import LoadingCard from '../LoadingCard.svelte'
import { roleLabel } from '../list-parts.js'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import RetryCard from '../RetryCard.svelte'
import SignInFirst from '../SignInFirst.svelte'
import { remake, useFlowState, useLoad } from '../use-flow.svelte.js'

/**
 * Shows who invited the user and to which organization, then accepts or declines. The
 * server only accepts an invitation that is pending and was sent to the signed-in email.
 */
const props: {
  /** The id from the invitation link. A malformed id shows "doesn't work" with no request. */
  invitationId: string | null | undefined
  /** Where "Continue" goes after joining. Only same-site paths and https links are kept. */
  continueURL?: string | undefined
  /** Runs after the invitation is accepted. */
  onaccepted?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const key = $derived(settingsKey(props.invitationId))
const flow = $derived(
  remake(key, () => acceptInvitationFlow(ui().client, { invitationId: props.invitationId })),
)
const live = useFlowState(() => flow)
const current = $derived(live.current)
const t = $derived(ui().t)
const links = $derived(ui().links)
const busy = $derived(current.status === 'submitting')
const values = $derived({
  organization: current.data?.organizationName ?? '',
  role: roleLabel(t, current.data?.role ?? ''),
  inviter: current.data?.inviterEmail ?? '',
})
useLoad(() => flow)
function accept(): void {
  void flow.accept().then((done) => done && props.onaccepted?.())
}
</script>

{#if current.step === 'sign-in'}
  <SignInFirst title={t('titles.invitation')} hint={t('hints.invitationSignIn')} />
{:else if current.step === 'invalid'}
  <Card title={t('titles.invitationInvalid')} subtitle={t('hints.invitationInvalid')} step="invalid">
    <NavLink href={links.reauthenticate} label={t('actions.otherAccount')} />
  </Card>
{:else if current.step === 'error'}
  <RetryCard error={current.error} onretry={() => void flow.load()} />
{:else if current.step === 'loading' || !current.data}
  <LoadingCard title={t('titles.invitation')} />
{:else if current.step === 'accepted'}
  <Card title={t('titles.invitationAccepted', { organization: current.data.organizationName })} step="accepted">
    <NavLink href={props.continueURL} label={t('actions.continue')} />
  </Card>
{:else if current.step === 'rejected'}
  <Card title={t('titles.invitationDeclined')} step="rejected" />
{:else}
  <Card
    title={t('titles.invitation')}
    subtitle={t(current.data?.inviterEmail ? 'hints.invitation' : 'hints.invitationNoInviter', values)}
    step="ready"
  >
    <div class={ui().cx('form')}>
      <Messages error={current.error} notice={null} />
      {#if current.error?.code === 'EMAIL_NOT_VERIFIED'}
        <NavLink href={links.verifyEmail} label={t('actions.resendVerification')} />
      {/if}
      <span class="ag-row">
        <Button type="button" {busy} onclick={accept}>{t('actions.accept')}</Button>
        <Button type="button" variant="secondary" disabled={busy} onclick={() => void flow.reject()}>{t('actions.decline')}</Button>
      </span>
    </div>
  </Card>
{/if}
