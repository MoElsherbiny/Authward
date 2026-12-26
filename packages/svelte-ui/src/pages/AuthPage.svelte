<!-- @component
One whole hosted page: the provider, a centered layout and the screen the route names. Resolve the route on the server with `resolveAuthPage`, then render this with it. Without `features` it asks the server what is turned on.
-->
<script lang="ts">
import {
  type AccountPageSettings,
  type AuthPageRoute,
  type AuthPageSession,
  authPageRedirect,
  authPageSettings,
  type OneTapSettings,
  openPage,
} from '@authward/ui-core'
import type { Snippet } from 'svelte'
import AuthUIProvider from '../AuthUIProvider.svelte'
import type { AuthUIProviderProps } from '../context.js'
import { useFeatures } from '../use-flow.svelte.js'
import PageScreen from './PageScreen.svelte'

/**
 * One whole hosted page: the provider, a centered layout and the screen the route names.
 * Resolve the route on the server with `resolveAuthPage`, then render this with it. Without
 * `features` it asks the server what is turned on.
 */
const props: Omit<AuthUIProviderProps, 'links' | 'callbackURL' | 'errorCallbackURL'> & {
  /** The page to show, from `resolveAuthPage` in `@authward/ui-core`. */
  route: AuthPageRoute
  /** The signed-in session, from `toAuthPageSession`. Settings pages need it. */
  session?: AuthPageSession | null | undefined
  /**
   * Runs when the organization page changes the session, such as `invalidateAll()`.
   * Default: reloads the organization page.
   */
  onsessionchange?: (() => void) | undefined
  /** The roles to offer on the members screen. */
  roles?: readonly string[] | undefined
  /** Which settings the account page shows. Default: what the server has on. */
  account?: AccountPageSettings | undefined
  /** Shows Google One Tap on the sign-in page. Off by default. */
  oneTap?: OneTapSettings | undefined
  /** Draws the QR code on the two-step setup screen. */
  qr?: Snippet<[string]> | undefined
} = $props()
const settings = $derived(authPageSettings(props.route))
const features = useFeatures(
  () => props.client,
  () => props.features,
)
const elsewhere = $derived(authPageRedirect(props.route, Boolean(props.session)))
const go = (url: string): void => openPage(url, props.navigate)
$effect(() => {
  if (elsewhere) go(elsewhere)
})
</script>

<AuthUIProvider {...props} {...settings} features={features.current} navigate={go}>
  <main class="ag-page" data-page={props.route.page}>
    <div class="ag-page-stack">
      {#if !elsewhere}
        <PageScreen
          route={props.route}
          session={props.session ?? null}
          roles={props.roles}
          account={props.account}
          oneTap={props.oneTap}
          qr={props.qr}
          onsessionchange={props.onsessionchange}
          {go}
        />
      {/if}
    </div>
  </main>
</AuthUIProvider>
