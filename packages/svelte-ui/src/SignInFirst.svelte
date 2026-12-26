<script lang="ts">
import Card from './Card.svelte'
import { useAuthUI } from './context.js'
import NavLink from './NavLink.svelte'
import Stack from './Stack.svelte'

/** Asks someone to sign in or up first, with links that lead back to this page. */
const props: { title: string; hint?: string | undefined } = $props()
const ui = useAuthUI()
const t = $derived(ui().t)
const links = $derived(ui().links)
</script>

<Card title={props.title} subtitle={props.hint} step="sign-in">
  <Stack>
    <NavLink href={links.signIn} label={t('actions.signIn')} />
    <NavLink href={links.signUp} label={t('actions.noAccount')} />
  </Stack>
</Card>
