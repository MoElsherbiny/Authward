<script lang="ts">
import { canConfirmPassword } from '@authward/ui-core'
import Button from '../Button.svelte'
import Card from '../Card.svelte'
import { useAuthUI } from '../context.js'
import Dialog from '../Dialog.svelte'
import NavLink from '../NavLink.svelte'
import Stack from '../Stack.svelte'
import { follow } from '../use-flow.svelte.js'
import ConfirmPassword from './ConfirmPassword.svelte'
import StepUp from './StepUp.svelte'

/** The prompt the provider shows while a call waits for a confirmation. */
const ui = useAuthUI()
const gate = $derived(ui().stepUp)
const need = follow(() => gate.need)
const t = $derived(ui().t)
const links = $derived(ui().links)
const code = $derived(need.current === 'code')
const ask = $derived(code || canConfirmPassword(ui().features))
const label = $derived(t(ask ? 'titles.stepUp' : 'titles.reauthenticate'))
const cancel = (): void => gate.cancel()
</script>

{#if need.current}
  <Dialog {label} onclose={cancel}>
    {#if code}
      <StepUp onconfirmed={() => gate.confirmed()} oncancel={cancel} />
    {:else if ask}
      <ConfirmPassword onconfirmed={() => gate.confirmed()} oncancel={cancel} />
    {:else}
      <Card title={label} subtitle={t('hints.reauthenticate')} step="sign-in">
        <Stack>
          <NavLink href={links.reauthenticate ?? links.signIn} label={t('actions.signIn')} />
          <Button type="button" variant="secondary" onclick={cancel}>{t('actions.cancel')}</Button>
        </Stack>
      </Card>
    {/if}
  </Dialog>
{/if}
