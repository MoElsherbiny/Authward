import * as ReactUI from '@authward/react-ui'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { shape } from '../../../tooling/ui-tests/parity'
import {
  AcceptInvitation,
  ApiKeys,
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
  VerifyEmail,
} from '../src'
import { fakeClient, render } from './render'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

async function reactShape(node: ReturnType<typeof createElement>): Promise<string> {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(node)
  })
  const html = shape(container)
  root.unmount()
  return html
}

const SCREENS = [
  ['SignIn', SignIn, ReactUI.SignIn, {}],
  ['SignUp', SignUp, ReactUI.SignUp, {}],
  ['ForgotPassword', ForgotPassword, ReactUI.ForgotPassword, {}],
  ['ResetPassword', ResetPassword, ReactUI.ResetPassword, { token: 'tok123' }],
  ['MagicLink', MagicLink, ReactUI.MagicLink, { email: 'nour@example.com' }],
  ['VerifyEmail', VerifyEmail, ReactUI.VerifyEmail, {}],
  ['EmailOtp', EmailOtp, ReactUI.EmailOtp, {}],
  ['ProfileSettings', ProfileSettings, ReactUI.ProfileSettings, { user: { name: 'Nour' } }],
  ['ChangePassword', ChangePassword, ReactUI.ChangePassword, {}],
  ['ChangeEmail', ChangeEmail, ReactUI.ChangeEmail, { requirePassword: true }],
  ['DeleteAccount', DeleteAccount, ReactUI.DeleteAccount, { requirePassword: true }],
  ['TwoFactorSetup', TwoFactorSetup, ReactUI.TwoFactorSetup, { enabled: true }],
  ['Sessions', Sessions, ReactUI.Sessions, {}],
  ['LinkedAccounts', LinkedAccounts, ReactUI.LinkedAccounts, {}],
  ['Passkeys', Passkeys, ReactUI.Passkeys, {}],
  ['ApiKeys', ApiKeys, ReactUI.ApiKeys, {}],
  ['OrganizationSwitcher', OrganizationSwitcher, ReactUI.OrganizationSwitcher, {}],
  ['CreateOrganization', CreateOrganization, ReactUI.CreateOrganization, {}],
  ['OrganizationMembers', OrganizationMembers, ReactUI.OrganizationMembers, {}],
  ['AcceptInvitation', AcceptInvitation, ReactUI.AcceptInvitation, { invitationId: 'bad id' }],
] as const

describe('Solid and React parity', () => {
  for (const [title, solid, react, props] of SCREENS) {
    it(`${title} renders the same markup in Solid and React, in English and Arabic`, async () => {
      for (const locale of ['en', 'ar']) {
        // Arrange
        const provider = { client: fakeClient(), locale, links: { signIn: '/in', signUp: '/up' } }
        // Act
        const fromReact = await reactShape(
          createElement(
            ReactUI.AuthUIProvider,
            provider,
            createElement(react as never, props as never),
          ),
        )
        const { container, dispose } = await render(solid, props, provider)
        const fromSolid = shape(container)
        dispose()
        // Assert
        expect(fromSolid).toBe(fromReact)
      }
    })
  }
})
