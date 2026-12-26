import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import {
  AcceptInvitation,
  ApiKeys,
  AuthUIProvider,
  ChangeEmail,
  ChangePassword,
  CreateOrganization,
  DeleteAccount,
  EmailOtp,
  ForgotPassword,
  LinkedAccounts,
  MagicLink,
  OrganizationMembers,
  OrganizationSwitcher,
  Passkeys,
  ProfileSettings,
  ResetPassword,
  Sessions,
  SignIn,
  SignUp,
  TwoFactorSetup,
  UserButton,
  VerifyEmail,
} from '../src'
import { violations } from './axe'
import { click, fakeClient, flush, render, submit } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const USER = { name: 'Ada Lovelace', email: 'ada@example.com' }

const SCREENS: ReadonlyArray<readonly [string, ReactNode]> = [
  ['SignIn', <SignIn key="a" />],
  ['SignUp', <SignUp key="a" />],
  ['ForgotPassword', <ForgotPassword key="a" />],
  ['ResetPassword', <ResetPassword key="a" token="tok" />],
  ['MagicLink', <MagicLink key="a" />],
  ['EmailOtp', <EmailOtp key="a" />],
  ['VerifyEmail', <VerifyEmail key="a" />],
  ['ProfileSettings', <ProfileSettings key="a" user={{ name: 'Ada' }} />],
  ['ChangeEmail', <ChangeEmail key="a" />],
  ['ChangePassword', <ChangePassword key="a" />],
  ['DeleteAccount', <DeleteAccount key="a" requirePassword />],
  ['TwoFactorSetup', <TwoFactorSetup key="a" enabled={false} />],
  ['TwoFactorSetup when on', <TwoFactorSetup key="a" enabled />],
  ['Passkeys', <Passkeys key="a" />],
  ['Sessions', <Sessions key="a" />],
  ['LinkedAccounts', <LinkedAccounts key="a" />],
  ['CreateOrganization', <CreateOrganization key="a" />],
  ['OrganizationSwitcher', <OrganizationSwitcher key="a" />],
  ['OrganizationMembers', <OrganizationMembers key="a" organizationId="org_1" />],
  ['AcceptInvitation', <AcceptInvitation key="a" invitationId="inv_1" />],
  ['ApiKeys', <ApiKeys key="a" />],
  ['UserButton', <UserButton key="a" user={USER} />],
]

const MODES = [
  { name: 'light', scheme: 'light', locale: 'en' },
  { name: 'dark', scheme: 'dark', locale: 'en' },
  { name: 'right-to-left', scheme: 'light', locale: 'ar' },
] as const

describe('every screen passes axe', () => {
  it('catches a real problem, so a pass means something', async () => {
    // Arrange
    const { container } = await render(<input type="text" />)
    // Act
    const found = await violations(container)
    // Assert
    expect(found.some((item) => item.startsWith('label:'))).toBe(true)
  })

  for (const mode of MODES) {
    it.each(SCREENS)(`%s in ${mode.name}`, async (_name, screen) => {
      // Arrange
      const { container } = await render(
        <AuthUIProvider client={fakeClient()} colorScheme={mode.scheme} locale={mode.locale}>
          {screen}
        </AuthUIProvider>,
      )
      await flush()
      // Act
      const found = await violations(container)
      // Assert
      expect(found).toEqual([])
    })
  }

  it.each(SCREENS.slice(0, 7))('%s with field errors showing', async (_name, screen) => {
    // Arrange
    const { container } = await render(
      <AuthUIProvider client={fakeClient()}>{screen}</AuthUIProvider>,
    )
    await submit(container)
    // Act
    const found = await violations(container)
    // Assert
    expect(found).toEqual([])
  })
  it('the open account panel passes axe', async () => {
    // Arrange
    const { container } = await render(
      <AuthUIProvider client={fakeClient()}>
        <UserButton user={USER} />
      </AuthUIProvider>,
    )
    // Act
    await click(container.querySelector('button[aria-expanded]'))
    const found = await violations(container)
    // Assert
    expect(container.querySelector('.ag-user-menu')).not.toBeNull()
    expect(found).toEqual([])
  })
})
