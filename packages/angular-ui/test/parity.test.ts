import * as ReactUI from '@authward/react-ui'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { ui } from './lib'
import { fakeClient, render } from './render'

const {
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
} = ui

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

afterEach(() => {
  document.body.innerHTML = ''
})

/** The screen's markup with generated ids replaced, so two frameworks can be compared. */
function shape(container: Element): string {
  const root = container.querySelector('.ag-root')
  if (!root) throw new Error('no root')
  // Angular screens sit in host elements drawn with display: contents, and its attribute
  // selectors stay on the element. Neither changes layout or meaning, so both are removed.
  for (const host of [...root.querySelectorAll('*')].filter((el) =>
    el.localName.startsWith('ag-'),
  )) {
    host.replaceWith(...host.childNodes)
  }
  for (const element of root.querySelectorAll('[agbutton], [agform]')) {
    element.removeAttribute('agbutton')
    element.removeAttribute('agform')
  }
  const ids = new Map<string, string>()
  const name = (value: string): string =>
    value
      .split(' ')
      .map((id) => {
        if (!ids.has(id)) ids.set(id, `id${ids.size}`)
        return ids.get(id)
      })
      .join(' ')
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const attr of ['id', 'for', 'aria-labelledby', 'aria-describedby', 'aria-controls']) {
      const value = element.getAttribute(attr)
      if (value) element.setAttribute(attr, name(value))
    }
    // Attribute order is not meaningful, so compare them sorted.
    const attrs = [...element.attributes].map((item) => [item.name, item.value] as const)
    for (const [key] of attrs) element.removeAttribute(key)
    for (const [key, value] of attrs.sort(([a], [b]) => a.localeCompare(b))) {
      element.setAttribute(key, value)
    }
  }
  return root.outerHTML.replace(/<!--.*?-->/g, '')
}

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

describe('Angular and React parity', () => {
  for (const [title, angular, react, props] of SCREENS) {
    it(`${title} renders the same markup in Angular and React, in English and Arabic`, async () => {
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
        const { container, dispose } = await render(angular, props, provider)
        const fromAngular = shape(container)
        dispose()
        // Assert
        expect(fromAngular).toBe(fromReact)
      }
    })
  }
})
