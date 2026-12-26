<script lang="ts">
import { type FlowError, type RequestStep } from '@authward/ui-core'
import type { Snippet } from 'svelte'
import Card from './Card.svelte'
import { useAuthUI } from './context.js'
import LoadingCard from './LoadingCard.svelte'
import RetryCard from './RetryCard.svelte'
import SignInFirst from './SignInFirst.svelte'

/** Every step of a request page. The question itself is the content. */
const props: {
  state: { readonly step: RequestStep; readonly error: FlowError | null }
  title: string
  done: string
  onretry: () => void
  children: Snippet
} = $props()
const ui = useAuthUI()
const step = $derived(props.state.step)
</script>

{#if step === 'ready'}
  {@render props.children()}
{:else if step === 'loading'}
  <LoadingCard title={props.title} />
{:else if step === 'sign-in'}
  <SignInFirst title={props.title} />
{:else if step === 'error'}
  <RetryCard error={props.state.error} onretry={props.onretry} />
{:else if step === 'done'}
  <Card title={props.done} step="done" />
{:else}
  <Card
    title={ui().t('titles.requestInvalid')}
    subtitle={ui().t('hints.requestInvalid')}
    step="invalid"
  />
{/if}
