import { afterEach, describe, expect, it } from 'vitest'
import { violations } from './axe'
import { ui } from './lib'
import { click, fakeClient, render, submit } from './render'

const { ForgotPassword, ResetPassword, SignIn, SignUp, UserButton } = ui

afterEach(() => {
  document.body.innerHTML = ''
})

const USER = { name: 'Ada Lovelace', email: 'ada@example.com' }

const SCREENS = [
  ['SignIn', SignIn, {}],
  ['SignUp', SignUp, {}],
  ['ForgotPassword', ForgotPassword, {}],
  ['ResetPassword', ResetPassword, { token: 'tok' }],
  ['UserButton', UserButton, { user: USER }],
] as const

const MODES = [
  { name: 'light', colorScheme: 'light', locale: 'en' },
  { name: 'dark', colorScheme: 'dark', locale: 'en' },
  { name: 'right-to-left', colorScheme: 'light', locale: 'ar' },
] as const

describe('every screen passes axe', () => {
  for (const mode of MODES) {
    it.each(SCREENS)(`%s in ${mode.name}`, async (_name, screen, props) => {
      // Arrange
      const { container } = await render(screen, props, {
        client: fakeClient(),
        colorScheme: mode.colorScheme,
        locale: mode.locale,
      })
      // Act
      const found = await violations(container)
      // Assert
      expect(found).toEqual([])
    })
  }

  it.each(SCREENS.slice(0, 4))('%s with field errors showing', async (_name, screen, props) => {
    // Arrange
    const { container } = await render(screen, props, { client: fakeClient() })
    await submit(container)
    // Act
    const found = await violations(container)
    // Assert
    expect(container.querySelector('[aria-invalid="true"]')).not.toBeNull()
    expect(found).toEqual([])
  })

  it('the open account panel passes axe', async () => {
    // Arrange
    const { container } = await render(UserButton, { user: USER }, { client: fakeClient() })
    // Act
    await click(container.querySelector('button[aria-expanded]'))
    const found = await violations(container)
    // Assert
    expect(container.querySelector('.ag-user-menu')).not.toBeNull()
    expect(found).toEqual([])
  })
})
