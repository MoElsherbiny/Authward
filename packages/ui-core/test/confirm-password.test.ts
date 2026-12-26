import { expect, it } from 'vitest'
import { confirmPasswordFlow, stepUpGate } from '../src'
import { fail, fakeClient, ok } from './fake-client'

it('clears a wrong password, and sends the held call again after the right one', async () => {
  // Arrange
  const client = fakeClient()
  client.reply('/set-password', fail('SESSION_NOT_FRESH', 403))
  client.reply('/set-password', ok({ status: true }))
  client.reply('/confirm-password', fail('INVALID_PASSWORD', 400))
  const gate = stepUpGate(client)
  const flow = confirmPasswordFlow(gate.client)
  // Act
  const held = gate.client.$fetch({ path: '/set-password', method: 'POST' })
  await Promise.resolve()
  flow.setField('password', 'wrong')
  await flow.submit()
  const refused = flow.get()
  flow.setField('password', 'right')
  await flow.submit()
  gate.confirmed()
  // Assert
  expect(refused.error?.message).toBe('errors.invalidPassword')
  expect(refused.values.password).toBe('')
  expect(flow.get().step).toBe('done')
  expect((await held).error).toBeNull()
})
