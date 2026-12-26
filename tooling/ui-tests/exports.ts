/// <reference path="./raw.d.ts" />
import { describe, expect, it } from 'vitest'

/** Every screen a kit has. A kit without one of them, or a README that hides it, fails here. */
export const SCREENS = [
  'AcceptInvitation',
  'ApiKeys',
  'ChangeEmail',
  'ChangePassword',
  'Consent',
  'CreateOrganization',
  'DeleteAccount',
  'DeviceApproval',
  'EmailOtp',
  'ForgotPassword',
  'InviteMember',
  'LinkedAccounts',
  'Logout',
  'MagicLink',
  'OrganizationMembers',
  'OrganizationSwitcher',
  'Passkeys',
  'PhoneOtp',
  'ProfileSettings',
  'ResetPassword',
  'Sessions',
  'SetPassword',
  'SignIn',
  'SignUp',
  'Sso',
  'StepUp',
  'TwoFactor',
  'TwoFactorSetup',
  'UserButton',
  'VerifyEmail',
] as const

/** Holds a kit to the full list of screens, and its README to what it really exports. */
export function exportsSuite(
  exports: Readonly<Record<string, unknown>>,
  readme: string,
  /** What this kit has on top, such as `AuthPage` in the web kits. */
  extra: readonly string[],
): void {
  describe('what the package has', () => {
    it.each([...SCREENS, ...extra])('exports %s and names it in the README', (name) => {
      // Assert
      expect(exports[name]).toBeDefined()
      expect(readme).toContain(`\`${name}\``)
    })

    it('names nothing in the README that is not there', () => {
      // Arrange
      const list = readme.slice(
        readme.indexOf("## What's included"),
        readme.indexOf('## Documentation'),
      )
      // Act
      const named = [...list.matchAll(/`([A-Z][A-Za-z]+)`/g)].map((match) => match[1] as string)
      // Assert
      expect(named.filter((name) => exports[name] === undefined)).toEqual([])
    })
  })
}
