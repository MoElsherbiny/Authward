<script lang="ts">
import { type SignInMethod } from '@authward/ui-core'
import EmailOtp from './EmailOtp.svelte'
import MagicLink from './MagicLink.svelte'
import PhoneOtp from './PhoneOtp.svelte'
import Sso from './Sso.svelte'

/** The form of the way to sign in someone picked, with a way back. */
const props: {
  method: SignInMethod
  email: string
  onback: () => void
  onsignedin?: (() => void) | undefined
} = $props()
const email = $derived(props.email)
</script>

{#if props.method === 'magic-link'}
  <MagicLink {email} onback={props.onback} />
{:else if props.method === 'email-code'}
  <EmailOtp {email} onback={props.onback} onsignedin={props.onsignedin} />
{:else if props.method === 'phone-code'}
  <PhoneOtp onback={props.onback} onsignedin={props.onsignedin} />
{:else}
  <Sso {email} onback={props.onback} />
{/if}
