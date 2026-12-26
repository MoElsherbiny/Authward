import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  type InputSignal,
  input,
  type Signal,
  type TemplateRef,
  untracked,
} from '@angular/core'
import {
  type AccountPageSettings,
  type AuthPageRoute,
  type AuthPageSession,
  type AuthUISettings,
  authPageOneTap,
  authPageRedirect,
  authPageSettings,
  type OneTapSettings,
  openPage,
  type UiFeatures,
} from '@authward/ui-core'
import { DeviceApproval } from '../forms/device-approval'
import { MagicLink, VerifyEmail } from '../forms/email'
import { AcceptInvitation } from '../forms/invitation'
import { OrganizationMembers } from '../forms/members'
import { EmailOtp, PhoneOtp } from '../forms/one-time-code'
import { CreateOrganization, OrganizationSwitcher } from '../forms/organizations'
import { ForgotPassword, ResetPassword } from '../forms/password-reset'
import { Consent, Logout } from '../forms/requests'
import { SignIn } from '../forms/sign-in'
import { SignUp } from '../forms/sign-up'
import { Sso } from '../forms/sso'
import { TwoFactor } from '../forms/two-factor'
import { CONTENTS } from '../host'
import { AuthUIProvider } from '../provider'
import { ProviderSettings } from '../settings'
import { serverFeatures } from '../use-flow'
import { AccountPage } from './account-page'

const SCREEN = `@switch (page()) {
    @case ('sign-in') {<ag-sign-in [email]="route().email" [error]="route().error" [oneTap]="promptSettings()" (signedIn)="next()" />}
    @case ('sign-up') {<ag-sign-up [email]="route().email" (signedIn)="next()" />}
    @case ('two-factor') {@if (route().challenge; as challenge) {<ag-two-factor [challenge]="challenge" (signedIn)="next()" />}}
    @case ('email-code') {<ag-email-otp [email]="route().email" (signedIn)="next()" />}
    @case ('phone-code') {<ag-phone-otp (signedIn)="next()" />}
    @case ('sso') {<ag-sso [email]="route().email" />}
    @case ('forgot-password') {<ag-forgot-password [resetURL]="route().links.resetPassword" [email]="route().email" />}
    @case ('reset-password') {<ag-reset-password [token]="route().token" />}
    @case ('magic-link') {<ag-magic-link [email]="route().email" />}
    @case ('verify-email') {<ag-verify-email [email]="route().email" />}
    @case ('accept-invitation') {<ag-accept-invitation [invitationId]="route().invitationId" [continueURL]="route().next" />}
    @case ('consent') {<ag-consent [consentRequest]="route().request" />}
    @case ('logout') {<ag-logout [logoutRequest]="route().request" [homeURL]="route().next" />}
    @case ('device') {<ag-device-approval [userCode]="route().userCode" />}
    @case ('account') {@if (session(); as session) {<ag-account-page [session]="session" [account]="account()" [qr]="qr()" [selfURL]="self()" [error]="route().error" />}}
    @case ('organization') {@if (session(); as session) {<ag-organization-switcher [activeOrganizationId]="session.session.activeOrganizationId" (switched)="changed()" />@if (session.session.activeOrganizationId; as active) {<ag-organization-members [organizationId]="active" [currentUserId]="session.user.id" [roles]="roles()" (left)="next()" />}<ag-create-organization (created)="changed()" />}}
  }`

/**
 * One whole hosted page: the provider, a centered layout and the screen the route names.
 * Resolve the route on the server with `resolveAuthPage`, then render this with it. Without
 * `features` it asks the server what is turned on.
 */
@Component({
  selector: 'ag-auth-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: CONTENTS,
  imports: [
    AcceptInvitation,
    AccountPage,
    AuthUIProvider,
    Consent,
    CreateOrganization,
    DeviceApproval,
    EmailOtp,
    ForgotPassword,
    Logout,
    MagicLink,
    OrganizationMembers,
    OrganizationSwitcher,
    PhoneOtp,
    ResetPassword,
    SignIn,
    SignUp,
    Sso,
    TwoFactor,
    VerifyEmail,
  ],
  template: `<ag-auth-ui-provider [client]="client()" [locale]="locale()" [locales]="locales()" [colorScheme]="colorScheme()" [theme]="theme()" [minPasswordLength]="minPasswordLength()" [features]="known()" [passkey]="passkey()" [appearance]="appearance()" [unstyled]="unstyled()" [nonce]="nonce()" [navigate]="go" [links]="address().links" [callbackURL]="address().callbackURL" [errorCallbackURL]="address().errorCallbackURL"><main class="ag-page" [attr.data-page]="page()"><div class="ag-page-stack">@if (!elsewhere()) {${SCREEN}}</div></main></ag-auth-ui-provider>`,
})
export class AuthPage extends ProviderSettings {
  /** The page to show, from `resolveAuthPage` in `@authward/ui-core`. */
  readonly route: InputSignal<AuthPageRoute> = input.required<AuthPageRoute>()
  /** The signed-in session, from `toAuthPageSession`. Settings pages need it. */
  readonly session: InputSignal<AuthPageSession | null | undefined> = input<
    AuthPageSession | null | undefined
  >()
  /** The roles to offer on the members screen. */
  readonly roles: InputSignal<readonly string[] | undefined> = input<
    readonly string[] | undefined
  >()
  /** Which settings the account page shows. Default: what the server has on. */
  readonly account: InputSignal<AccountPageSettings | undefined> = input<
    AccountPageSettings | undefined
  >()
  /** Shows Google One Tap on the sign-in page. Off by default. */
  readonly oneTap: InputSignal<OneTapSettings | undefined> = input<OneTapSettings | undefined>()
  /** Draws the QR code on the two-step setup screen. The link is the implicit value. */
  readonly qr: InputSignal<TemplateRef<{ $implicit: string }> | undefined> = input<
    TemplateRef<{ $implicit: string }> | undefined
  >()
  /**
   * Runs when the organization page changes the session, to load it again. Default: reloads the
   * organization page.
   */
  readonly reloadSession: InputSignal<(() => void) | undefined> = input<(() => void) | undefined>()
  protected readonly page: Signal<AuthPageRoute['page']> = computed(() => this.route().page)
  protected readonly known: Signal<Partial<UiFeatures> | undefined> = serverFeatures(
    this.client,
    this.features,
  )
  protected readonly address: Signal<
    Pick<AuthUISettings, 'links' | 'callbackURL' | 'errorCallbackURL'>
  > = computed(() => authPageSettings(this.route()))
  protected readonly promptSettings: Signal<OneTapSettings | undefined> = computed(() =>
    authPageOneTap(this.route(), this.oneTap()),
  )
  protected readonly elsewhere: Signal<string | null> = computed(() =>
    authPageRedirect(this.route(), Boolean(this.session())),
  )
  protected readonly go: (url: string) => void = (url) => openPage(url, this.navigate())

  constructor() {
    super()
    afterRenderEffect(() => {
      const url = this.elsewhere()
      if (url) untracked(() => this.go(url))
    })
  }

  protected self(): string {
    return `${this.route().basePath}/${this.page()}`
  }

  protected next(): void {
    this.go(this.route().next)
  }

  protected changed(): void {
    const reload = this.reloadSession()
    if (reload) reload()
    else this.go(this.self())
  }
}
