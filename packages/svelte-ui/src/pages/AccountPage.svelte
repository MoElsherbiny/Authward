<!-- @component
Every account setting the server has on, in one column.
-->
<script lang="ts">
import {
  type AccountPageSettings,
  type AuthPageSession,
  accountSections,
  type FlowError,
} from '@authward/ui-core'
import type { Snippet } from 'svelte'
import { useAuthUI } from '../context.js'
import ApiKeys from '../forms/ApiKeys.svelte'
import ChangeEmail from '../forms/ChangeEmail.svelte'
import ChangePassword from '../forms/ChangePassword.svelte'
import DeleteAccount from '../forms/DeleteAccount.svelte'
import LinkedAccounts from '../forms/LinkedAccounts.svelte'
import Passkeys from '../forms/Passkeys.svelte'
import ProfileSettings from '../forms/ProfileSettings.svelte'
import Sessions from '../forms/Sessions.svelte'
import SetPassword from '../forms/SetPassword.svelte'
import TwoFactorSetup from '../forms/TwoFactorSetup.svelte'
import Messages from '../Messages.svelte'

/** Every account setting the server has on, in one column. */
const props: {
  session: AuthPageSession
  account?: AccountPageSettings | undefined
  /** Draws the QR code on the two-step setup screen. */
  qr?: Snippet<[string]> | undefined
  /** This page's own address, where provider pages and emailed links come back to. */
  selfURL?: string | undefined
  /** What went wrong before a redirect back here, such as while connecting an account. */
  error?: FlowError | null | undefined
} = $props()
const ui = useAuthUI()
const show = $derived(accountSections(ui().features, props.account))
const requirePassword = $derived(show.askPassword)
const user = $derived(props.session.user)
</script>

{#if props.error}<Messages error={props.error} notice={null} />{/if}
<ProfileSettings {user} />
{#if show.changeEmail}<ChangeEmail {requirePassword} callbackURL={props.selfURL} />{/if}
{#if show.password === 'change'}<ChangePassword />{/if}
{#if show.password === 'set'}<SetPassword />{/if}
{#if show.twoFactor}
  <TwoFactorSetup enabled={user.twoFactorEnabled === true} {requirePassword} qr={props.qr} />
{/if}
{#if show.passkeys}<Passkeys />{/if}
<Sessions currentSessionId={props.session.session.id} />
{#if show.providers}
  <LinkedAccounts providers={show.providers} callbackURL={props.selfURL} />
{/if}
{#if show.apiKeys}<ApiKeys />{/if}
{#if show.deleteAccount}<DeleteAccount {requirePassword} />{/if}
