<script lang="ts">
import type { Component } from 'svelte'
import { AuthUIProvider, type AuthUIProviderProps } from '../src'

// biome-ignore lint/suspicious/noExplicitAny: any screen, with its own props
type AnyScreen = Component<any>
const {
  provider,
  screen: Screen,
  props,
}: { provider: AuthUIProviderProps; screen: AnyScreen; props: Record<string, unknown> } = $props()
</script>

<AuthUIProvider {...provider}><Screen {...props} /></AuthUIProvider>
