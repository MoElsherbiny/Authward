import { expect, it } from 'vitest'
import { password } from './validate'

it('counts Unicode code points for new passwords', () => {
  expect(password()('🪴'.repeat(14))).toBe('fields.passwordTooShort')
  expect(password()('🪴'.repeat(15))).toBeNull()
  expect(password(8)('🪴'.repeat(7))).toBe('fields.passwordTooShort')
})
