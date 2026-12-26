<script lang="ts">
import {
  type AccountPageSettings,
  type AuthPageRoute,
  type AuthPageSession,
  authPageOneTap,
  type OneTapSettings,
} from '@authward/ui-core'
import type { Snippet } from 'svelte'
import AcceptInvitation from '../forms/AcceptInvitation.svelte'
import Consent from '../forms/Consent.svelte'
import CreateOrganization from '../forms/CreateOrganization.svelte'
import DeviceApproval from '../forms/DeviceApproval.svelte'
import EmailOtp from '../forms/EmailOtp.svelte'
import ForgotPassword from '../forms/ForgotPassword.svelte'
import Logout from '../forms/Logout.svelte'
import MagicLink from '../forms/MagicLink.svelte'
import OrganizationMembers from '../forms/OrganizationMembers.svelte'
import OrganizationSwitcher from '../forms/OrganizationSwitcher.svelte'
import PhoneOtp from '../forms/PhoneOtp.svelte'
import ResetPassword from '../forms/ResetPassword.svelte'
import SignIn from '../forms/SignIn.svelte'
import SignUp from '../forms/SignUp.svelte'
import Sso from '../forms/Sso.svelte'
import TwoFactor from '../forms/TwoFactor.svelte'
import VerifyEmail from '../forms/VerifyEmail.svelte'
import AccountPage from './AccountPage.svelte'

/** The screen a hosted route names. */
const props: {
  route: AuthPageRoute
  session: AuthPageSession | null
  roles: readonly string[] | undefined
  account: AccountPageSettings | undefined
  oneTap: OneTapSettings | undefined
  qr: Snippet<[string]> | undefined
  onsessionchange: (() => void) | undefined
  go: (url: string) => void
} = $props()
const route = $derived(props.route)
const page = $derived(route.page)
const email = $derived(route.email)
const self = $derived(`${route.basePath}/${page}`)
const active = $derived(props.session?.session.activeOrganizationId ?? null)
const done = (): void => props.go(route.next)
function changed(): void {
  if (props.onsessionchange) props.onsessionchange()
  else props.go(self)
}
</script>

{#if page === 'sign-in'}
  <SignIn
    onsignedin={done}
    {email}
    error={route.error}
    oneTap={authPageOneTap(route, props.oneTap)}
  />
{:else if page === 'sign-up'}
  <SignUp onsignedin={done} {email} />
{:else if page === 'two-factor' && route.challenge}
  <TwoFactor challenge={route.challenge} onsignedin={done} />
{:else if page === 'email-code'}
  <EmailOtp onsignedin={done} {email} />
{:else if page === 'phone-code'}
  <PhoneOtp onsignedin={done} />
{:else if page === 'sso'}
  <Sso {email} />
{:else if page === 'forgot-password'}
  <ForgotPassword resetURL={route.links.resetPassword} {email} />
{:else if page === 'reset-password'}
  <ResetPassword token={route.token} />
{:else if page === 'magic-link'}
  <MagicLink {email} />
{:else if page === 'verify-email'}
  <VerifyEmail {email} />
{:else if page === 'accept-invitation'}
  <AcceptInvitation invitationId={route.invitationId} continueURL={route.next} />
{:else if page === 'consent'}
  <Consent consentRequest={route.request} />
{:else if page === 'logout'}
  <Logout logoutRequest={route.request} homeURL={route.next} />
{:else if page === 'device'}
  <DeviceApproval userCode={route.userCode} />
{:else if page === 'account' && props.session}
  <AccountPage
    session={props.session}
    account={props.account}
    qr={props.qr}
    selfURL={self}
    error={route.error}
  />
{:else if page === 'organization' && props.session}
  <OrganizationSwitcher activeOrganizationId={active} onswitch={changed} />
  {#if active}
    <OrganizationMembers
      organizationId={active}
      currentUserId={props.session.user.id}
      roles={props.roles}
      onleave={done}
    />
  {/if}
  <CreateOrganization oncreated={changed} />
{/if}
