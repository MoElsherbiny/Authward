import {
  type AuthPageRoute,
  type AuthPageSession,
  authPageOneTap,
  authPageRedirect,
  authPageSettings,
  type OneTapSettings,
  openPage,
} from '@authward/ui-core'
import h from '@solidjs/h'
import { createEffect, createMemo, merge, type Element as SolidElement, untrack } from 'solid-js'
import { switching } from '../context'
import { DeviceApproval } from '../forms/device-approval'
import { MagicLink, VerifyEmail } from '../forms/email'
import { AcceptInvitation } from '../forms/invitation'
import { OrganizationMembers } from '../forms/members'
import { EmailOtp, PhoneOtp } from '../forms/one-time-code'
import { CreateOrganization, OrganizationSwitcher } from '../forms/organizations'
import { ForgotPassword, ResetPassword } from '../forms/password'
import { Consent, Logout } from '../forms/requests'
import { SignIn } from '../forms/sign-in'
import { SignUp } from '../forms/sign-up'
import { Sso } from '../forms/sso'
import { TwoFactor } from '../forms/two-factor'
import { AuthUIProvider, type AuthUIProviderProps } from '../provider'
import { useFeatures } from '../use-flow'
import { AccountPage, type AccountPageOptions } from './account-page'

/** Settings for {@link AuthPage}. */
export interface AuthPageProps
  extends Omit<AuthUIProviderProps, 'links' | 'callbackURL' | 'errorCallbackURL' | 'children'> {
  /** The page to show, from `resolveAuthPage` in `@authward/ui-core`. */
  readonly route: AuthPageRoute
  /** The signed-in session, from `toAuthPageSession`. Settings pages need it. */
  readonly session?: AuthPageSession | null | undefined
  /** Moves to a path of your app, such as `router.push`. Other addresses load the page. */
  readonly navigate?: ((url: string) => void) | undefined
  /**
   * Runs when the organization page changes the session, such as `router.refresh()`.
   * Default: reloads the organization page.
   */
  readonly onSessionChange?: ((event?: unknown) => void) | undefined
  /** The roles to offer on the members screen. */
  readonly roles?: readonly string[] | undefined
  /** Which settings the account page shows. Default: what the server has on. */
  readonly account?: AccountPageOptions | undefined
  /** Shows Google One Tap on the sign-in page. Off by default. */
  readonly oneTap?: OneTapSettings | undefined
}

type Go = (url: string) => void

function settingsScreen(props: AuthPageProps, session: AuthPageSession, go: Go): unknown {
  const { route } = props
  const self = `${route.basePath}/${route.page}`
  if (route.page === 'account') {
    const { account } = props
    return h(AccountPage, { session, account, selfURL: self, error: route.error })
  }
  const active = session.session.activeOrganizationId
  const changed = (_value: unknown): void => {
    if (props.onSessionChange) props.onSessionChange(undefined)
    else go(self)
  }
  return [
    h(OrganizationSwitcher, { activeOrganizationId: active, onSwitch: changed }),
    active
      ? h(OrganizationMembers, {
          organizationId: active,
          currentUserId: session.user.id,
          roles: props.roles,
          onLeave: (_event: unknown) => go(route.next),
        })
      : null,
    h(CreateOrganization, { onCreated: changed }),
  ]
}

function screen(props: AuthPageProps, go: Go): unknown {
  const { route, session } = props
  const { email, error, challenge } = route
  const onSignedIn = (_event: unknown): void => go(route.next)
  switch (route.page) {
    case 'sign-in':
      return h(SignIn, { onSignedIn, email, error, oneTap: authPageOneTap(route, props.oneTap) })
    case 'sign-up':
      return h(SignUp, { onSignedIn, email })
    case 'two-factor':
      return challenge ? h(TwoFactor, { challenge, onSignedIn }) : null
    case 'email-code':
      return h(EmailOtp, { onSignedIn, email })
    case 'phone-code':
      return h(PhoneOtp, { onSignedIn })
    case 'sso':
      return h(Sso, { email })
    case 'forgot-password':
      return h(ForgotPassword, { resetURL: route.links.resetPassword, email })
    case 'reset-password':
      return h(ResetPassword, { token: route.token })
    case 'magic-link':
      return h(MagicLink, { email })
    case 'verify-email':
      return h(VerifyEmail, { email })
    case 'accept-invitation':
      return h(AcceptInvitation, { invitationId: route.invitationId, continueURL: route.next })
    case 'consent':
      return h(Consent, { consentRequest: route.request })
    case 'logout':
      return h(Logout, { logoutRequest: route.request, homeURL: route.next })
    case 'device':
      return h(DeviceApproval, { userCode: route.userCode })
    default:
      return session ? settingsScreen(props, session, go) : null
  }
}

/** The screen of a page. A component of its own, so it is made inside the provider. */
function PageBody(body: { readonly page: AuthPageProps | null; readonly go: Go }): SolidElement {
  return switching(() => (body.page ? screen(body.page, body.go) : null))
}

/**
 * One whole hosted page: the provider, a centered layout and the screen the route names.
 * Resolve the route on the server with `resolveAuthPage`, then render this with it. Without
 * `features` it asks the server what is turned on.
 */
export function AuthPage(props: AuthPageProps): SolidElement {
  const go: Go = (url) =>
    openPage(
      url,
      untrack(() => props.navigate),
    )
  const features = useFeatures(
    untrack(() => props.client),
    () => props.features,
  )
  const elsewhere = createMemo(() => authPageRedirect(props.route, Boolean(props.session)))
  createEffect(elsewhere, (url) => {
    if (url) go(url)
  })
  const settings = merge(props, {
    get links() {
      return authPageSettings(props.route).links
    },
    get callbackURL() {
      return props.route.returnURL
    },
    get errorCallbackURL() {
      return props.route.returnURL
    },
    get features() {
      return features()
    },
    navigate: go,
    get children() {
      return h('main', { class: 'ag-page', 'data-page': () => props.route.page }, [
        h(
          'div',
          { class: 'ag-page-stack' },
          h(PageBody, { page: () => (elsewhere() ? null : props), go }),
        ),
      ]) as unknown as SolidElement
    },
  }) as unknown as AuthUIProviderProps
  return AuthUIProvider(settings)
}
