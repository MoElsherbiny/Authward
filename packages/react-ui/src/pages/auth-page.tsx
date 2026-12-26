import {
  type AuthPageRoute,
  type AuthPageSession,
  authPageOneTap,
  authPageRedirect,
  authPageSettings,
  type OneTapSettings,
  openPage,
} from '@authward/ui-core'
import { type ReactNode, useEffect, useMemo } from 'react'
import { Consent } from '../forms/consent'
import { DeviceApproval } from '../forms/device-approval'
import { MagicLink, VerifyEmail } from '../forms/email'
import { AcceptInvitation } from '../forms/invitation'
import { Logout } from '../forms/logout'
import { EmailOtp, PhoneOtp } from '../forms/one-time-code'
import { ForgotPassword, ResetPassword } from '../forms/password'
import { SignIn } from '../forms/sign-in'
import { SignUp } from '../forms/sign-up'
import { Sso } from '../forms/sso'
import { TwoFactor } from '../forms/two-factor'
import { AuthUIProvider, type AuthUIProviderProps } from '../provider'
import { useFeatures } from '../use-flow'
import { AccountPage, type AccountPageOptions } from './account-page'
import { OrganizationPage } from './organization-page'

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
  readonly onSessionChange?: (() => void) | undefined
  /** The roles to offer on the members screen. */
  readonly roles?: readonly string[] | undefined
  /** Which settings the account page shows. Default: what the server has on. */
  readonly account?: AccountPageOptions | undefined
  /** Shows Google One Tap on the sign-in page. Off by default. */
  readonly oneTap?: OneTapSettings | undefined
}

type ScreenProps = AuthPageProps & { readonly go: (url: string) => void }

/** The settings pages, for a session that is known to be there. */
function SettingsScreen(props: ScreenProps & { readonly session: AuthPageSession }): ReactNode {
  const { route, go, session } = props
  if (route.page === 'account') {
    return (
      <AccountPage
        session={session}
        account={props.account}
        selfURL={`${route.basePath}/account`}
        error={route.error}
      />
    )
  }
  return (
    <OrganizationPage
      session={session}
      roles={props.roles}
      onLeave={() => go(route.next)}
      onChange={props.onSessionChange ?? (() => go(`${route.basePath}/organization`))}
    />
  )
}

function Screen(props: ScreenProps): ReactNode {
  const { route, go, session } = props
  const { email } = route
  const done = (): void => go(route.next)
  switch (route.page) {
    case 'sign-in':
      return (
        <SignIn
          onSignedIn={done}
          email={email}
          error={route.error}
          oneTap={authPageOneTap(route, props.oneTap)}
        />
      )
    case 'sign-up':
      return <SignUp onSignedIn={done} email={email} />
    case 'two-factor':
      return route.challenge ? <TwoFactor challenge={route.challenge} onSignedIn={done} /> : null
    case 'email-code':
      return <EmailOtp onSignedIn={done} email={email} />
    case 'phone-code':
      return <PhoneOtp onSignedIn={done} />
    case 'sso':
      return <Sso email={email} />
    case 'forgot-password':
      return <ForgotPassword resetURL={route.links.resetPassword} email={email} />
    case 'reset-password':
      return <ResetPassword token={route.token} />
    case 'magic-link':
      return <MagicLink email={email} />
    case 'verify-email':
      return <VerifyEmail email={email} />
    case 'accept-invitation':
      return <AcceptInvitation invitationId={route.invitationId} continueURL={route.next} />
    case 'consent':
      return <Consent consentRequest={route.request} />
    case 'logout':
      return <Logout logoutRequest={route.request} homeURL={route.next} />
    case 'device':
      return <DeviceApproval userCode={route.userCode} />
    default:
      return session ? <SettingsScreen {...props} session={session} /> : null
  }
}

/**
 * One whole hosted page: the provider, a centered layout and the screen the route names.
 * Resolve the route on the server with `resolveAuthPage`, then render this with it. Without
 * `features` it asks the server what is turned on.
 */
export function AuthPage(props: AuthPageProps): ReactNode {
  const { route, session, navigate, client } = props
  const go = useMemo(() => (url: string) => openPage(url, navigate), [navigate])
  const settings = useMemo(() => authPageSettings(route), [route])
  const features = useFeatures(client, props.features)
  const elsewhere = authPageRedirect(route, Boolean(session))
  useEffect(() => {
    if (elsewhere) go(elsewhere)
  }, [elsewhere, go])
  return (
    <AuthUIProvider {...props} {...settings} features={features} navigate={go}>
      <main className="ag-page" data-page={route.page}>
        <div className="ag-page-stack">{elsewhere ? null : <Screen {...props} go={go} />}</div>
      </main>
    </AuthUIProvider>
  )
}
