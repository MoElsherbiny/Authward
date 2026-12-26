<!-- @component
An avatar button that opens a small account menu: who is signed in, a link to settings and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
-->
<script lang="ts">
import { accountMenuFlow } from '@authward/ui-core'
import Avatar from '../Avatar.svelte'
import Button from '../Button.svelte'
import { useAuthUI } from '../context.js'
import Messages from '../Messages.svelte'
import NavLink from '../NavLink.svelte'
import { useFlowState } from '../use-flow.svelte.js'

/**
 * An avatar button that opens a small account panel: who is signed in, a link to settings
 * and sign out. Escape closes it and gives focus back to the button; pressing elsewhere closes it too.
 */
const props: {
  user: { name?: string | null | undefined; email: string; image?: string | null | undefined }
  /** The account settings page. Only same-site paths and https links are kept. */
  settingsURL?: string | undefined
  /** Runs after sign-out, such as a redirect to the sign-in page. */
  onsignout?: (() => void) | undefined
} = $props()
const ui = useAuthUI()
const flow = accountMenuFlow(ui().client)
const live = useFlowState(flow)
const menuId = $props.id()
let open = $state(false)
let root: HTMLElement | undefined = $state()
let trigger: HTMLButtonElement | undefined = $state()
const t = $derived(ui().t)
const name = $derived(props.user.name?.trim() || props.user.email)
$effect(() => {
  if (!open) return
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    open = false
    trigger?.focus()
  }
  // Pressing or tabbing anywhere else closes the menu, and focus stays where it went.
  const onOutside = (event: Event): void => {
    if (!root?.contains(event.target as Node)) open = false
  }
  document.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onOutside)
  document.addEventListener('focusin', onOutside)
  return () => {
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('pointerdown', onOutside)
    document.removeEventListener('focusin', onOutside)
  }
})
async function signOut(): Promise<void> {
  if (await flow.signOut()) props.onsignout?.()
}
</script>

<div class="ag-user" bind:this={root}>
  <button
    bind:this={trigger}
    type="button"
    class="ag-user-trigger"
    aria-expanded={open ? 'true' : 'false'}
    aria-controls={open ? menuId : undefined}
    aria-label={t('actions.accountMenu', { name })}
    onclick={() => {
      open = !open
    }}
  >
    <Avatar name={props.user.name} email={props.user.email} image={props.user.image} />
  </button>
  {#if open}
    <div class={`${ui().cx('card')} ag-user-menu`} id={menuId}>
      <p class={ui().cx('label')}>{name}</p>
      <p class={ui().cx('hint')}>{t('labels.signedInAs', { email: props.user.email })}</p>
      <Messages error={live.current.error} notice={null} />
      <NavLink href={props.settingsURL} label={t('actions.manageAccount')} />
      <Button
        type="button"
        variant="secondary"
        busy={live.current.status === 'submitting'}
        onclick={() => void signOut()}
      >
        {t('actions.signOut')}
      </Button>
    </div>
  {/if}
</div>
