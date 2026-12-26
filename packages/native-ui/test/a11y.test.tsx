import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AcceptInvitation,
  ApiKeys,
  ChangeEmail,
  ChangePassword,
  Consent,
  CreateOrganization,
  DeleteAccount,
  DeviceApproval,
  EmailOtp,
  ForgotPassword,
  LinkedAccounts,
  Logout,
  MagicLink,
  OrganizationMembers,
  OrganizationSwitcher,
  Passkeys,
  PhoneOtp,
  ProfileSettings,
  ResetPassword,
  Sessions,
  SetPassword,
  SignIn,
  SignUp,
  Sso,
  StepUp,
  TwoFactor,
  TwoFactorSetup,
  UserButton,
} from '../src'
import { violations } from './axe'
import { button, byLabel, fakeClient, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const links = { signIn: '/in', signUp: '/up', forgotPassword: '/forgot' }
const screens: readonly [string, ReactNode][] = [
  ['sign-in', <SignIn key="a" />],
  ['sign-up', <SignUp key="b" />],
  ['forgot password', <ForgotPassword key="c" />],
  ['reset password', <ResetPassword key="d" token="tok123" />],
  ['user button', <UserButton key="e" user={{ name: 'Ada', email: 'ada@a.test' }} />],
  ['sessions', <Sessions key="f" />],
  ['linked accounts', <LinkedAccounts key="g" providers={[{ id: 'github', label: 'GitHub' }]} />],
  ['profile', <ProfileSettings key="h" user={{ name: 'Ada' }} />],
  ['change password', <ChangePassword key="i" />],
  ['change email', <ChangeEmail key="j" requirePassword />],
  ['delete account', <DeleteAccount key="k" requirePassword />],
  ['passkeys', <Passkeys key="l" register={async () => ({ data: {}, error: null })} />],
  ['API keys', <ApiKeys key="m" />],
  ['two-factor setup', <TwoFactorSetup key="n" enabled />],
  ['organization switcher', <OrganizationSwitcher key="o" />],
  ['create organization', <CreateOrganization key="p" />],
  ['members', <OrganizationMembers key="q" organizationId="o1" />],
  ['invitation', <AcceptInvitation key="r" invitationId="../bad" />],
  ['two-factor', <TwoFactor key="s" challenge={{ method: 'totp', methods: ['totp', 'sms'] }} />],
  ['magic link', <MagicLink key="t" />],
  ['email code', <EmailOtp key="u" />],
  ['phone code', <PhoneOtp key="v" />],
  ['single sign-on', <Sso key="w" />],
  ['step-up', <StepUp key="x" onConfirmed={() => undefined} onCancel={() => undefined} />],
  ['set password', <SetPassword key="y" />],
  ['device approval', <DeviceApproval key="z" userCode="ABCD-EFGH" />],
  ['consent', <Consent key="1" consentRequest="req_1" />],
  ['logout', <Logout key="2" logoutRequest="req_1" />],
]

describe('accessibility (React Native, through react-native-web)', () => {
  it.each(screens)('%s has no axe violations in light and dark, LTR and RTL', async (_, screen) => {
    // Arrange
    const results: string[] = []
    for (const colorScheme of ['light', 'dark'] as const) {
      for (const locale of ['en', 'ar'] as const) {
        const view = await render(screen, {
          client: fakeClient(),
          links,
          onNavigate: () => undefined,
          colorScheme,
          locale,
        })
        // Act
        results.push(...(await violations(view.container)))
        view.dispose()
      }
    }
    // Assert
    expect(results).toEqual([])
  })

  it('has no violations with errors showing, on the two-factor step or with the panel open', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', { data: { challenge: 'totp' }, error: null })
    const empty = await render(<SignIn />, { client: fakeClient() })
    await press(button(empty.container, 'Sign in'))
    const twoFactor = await render(<SignIn />, { client })
    await type(byLabel(twoFactor.container, 'Email'), 'ada@example.com')
    await type(byLabel(twoFactor.container, 'Password'), 'secret pass')
    await press(button(twoFactor.container, 'Sign in'))
    const menu = await render(<UserButton user={{ email: 'ada@a.test' }} />, {
      client: fakeClient(),
    })
    await press(menu.container.querySelector('[aria-expanded]'))
    // Act
    const found = [
      ...(await violations(empty.container)),
      ...(await violations(twoFactor.container)),
      ...(await violations(menu.container)),
    ]
    // Assert
    expect(twoFactor.container.querySelector('h2')?.textContent).toBe('Two-step verification')
    expect(found).toEqual([])
  })

  it('has no violations on filled lists: members with roles and a new API key', async () => {
    // Arrange
    const client = fakeClient()
    const user = { id: 'u2', name: 'Bo', email: 'bo@a.test', image: null }
    client.reply('/organization/list-members', {
      data: [{ id: 'm2', organizationId: 'o1', userId: 'u2', role: 'member', user }],
      error: null,
    })
    client.reply('/api-key/list', { data: { apiKeys: [] }, error: null })
    client.reply('/api-key/create', { data: { key: 'ag_secret', apiKey: {} }, error: null })
    const members = await render(<OrganizationMembers organizationId="o1" />, { client })
    const keys = await render(<ApiKeys />, { client, copyText: () => undefined })
    await type(byLabel(keys.container, 'Key name'), 'CI')
    await press(button(keys.container, 'Create key'))
    // Act
    const found = [...(await violations(members.container)), ...(await violations(keys.container))]
    // Assert
    expect(members.container.querySelector('[role="radiogroup"]')).not.toBeNull()
    expect(keys.container.textContent).toContain('ag_secret')
    expect(found).toEqual([])
  })

  it('draws the dark palette when asked', async () => {
    // Act
    const { container } = await render(<SignIn />, { client: fakeClient(), colorScheme: 'dark' })
    // Assert
    const card = container.querySelector<HTMLElement>('[data-testid="ag-step-credentials"]')
    expect(card ? getComputedStyle(card).backgroundColor : '').toMatch(/10, 10, 10|#0a0a0a/i)
  })
})
