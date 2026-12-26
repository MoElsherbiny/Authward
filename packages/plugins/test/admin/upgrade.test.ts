import { expect, it } from 'vitest'
import { admin } from '../../src/admin/plugin'
import { twoFactor } from '../../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from '../fixtures/harness'
import { enableTotp } from '../fixtures/two-factor'

it('lets an existing admin enroll, prove a factor, and recover on another device without transferring privilege proofs', async () => {
  const { auth } = pluginAuth([admin(), twoFactor({ stepUp: true })])
  const owner = await signedUp(auth, { 'x-real-ip': '192.0.2.1' })
  const ctx = await auth.$context
  const session = await owner.json<{ user: { id: string } }>('/get-session')
  await ctx.store.update('user', [{ field: 'id', value: session.data.user.id }], { role: 'admin' })
  const other = new Browser(auth, { 'x-real-ip': '192.0.2.2' })
  const target = await other.json<{ user: { id: string } }>('/sign-up/email', {
    body: { email: 'other@example.test', password: PASSWORD, name: 'Other' },
  })
  const change = (browser: Browser) =>
    browser.json('/admin/set-role', { body: { userId: target.data.user.id, role: 'user' } })
  expect((await change(owner)).data.code).toBe('STEP_UP_REQUIRED')
  const { backupCodes } = await enableTotp(owner)
  const proof = await owner.call('/two-factor/step-up', {
    body: { code: backupCodes[0], method: 'backup-code' },
  })
  expect(proof.ok).toBe(true)
  expect((await change(owner)).status).toBe(200)
  const replacement = new Browser(auth, { 'x-real-ip': '192.0.2.3' })
  expect((await signIn(replacement)).data.challenge).toBe('totp')
  const recover = (index: number) =>
    replacement.call('/two-factor/verify', {
      body: { method: 'backup-code', code: backupCodes[index] },
    })
  expect((await recover(0)).ok).toBe(false)
  expect((await recover(1)).ok).toBe(true)
  expect((await change(replacement)).data.code).toBe('STEP_UP_REQUIRED')
  expect(
    (
      await replacement.call('/two-factor/step-up', {
        body: { code: backupCodes[2], method: 'backup-code' },
      })
    ).ok,
  ).toBe(true)
  expect((await change(replacement)).status).toBe(200)
})
