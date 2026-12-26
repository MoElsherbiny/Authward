import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { takeFromBudget } from '../src/shared/throttle'
import { twoFactor } from '../src/two-factor/plugin'
import { PASSWORD, pluginAuth, signedUp } from './fixtures/harness'
import { orgAuth } from './fixtures/org'
import { enableTotp } from './fixtures/two-factor'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('F-02: organization privilege escalation & cross-tenant oracle', () => {
  it('blocks custom-role vertical escalation on inviteMember and updateMemberRole, plus self-change', async () => {
    const setup = orgAuth()
    const owner = await setup.person('Ada')
    const orgId = await setup.createOrg(owner.browser, 'Acme')
    await owner.browser.json('/organization/create-role', {
      body: {
        organizationId: orgId,
        role: 'hr',
        permission: { member: ['update'], invitation: ['create'] },
      },
    })
    const hr = await setup.join(owner.browser, orgId, 'Bob', 'hr')
    const member = await setup.join(owner.browser, orgId, 'Carol', 'member')
    const adminUser = await setup.join(owner.browser, orgId, 'Dan', 'admin')
    const list = await owner.browser.json<{ items: { id: string; userId: string }[] }>(
      `/organization/list-members?organizationId=${orgId}`,
    )
    const hrMemberId = list.data.items.find((m) => m.userId === hr.id)?.id
    const carolMemberId = list.data.items.find((m) => m.userId === member.id)?.id
    const danMemberId = list.data.items.find((m) => m.userId === adminUser.id)?.id

    const inviteAdmin = await hr.browser.json<{ code: string }>('/organization/invite-member', {
      body: { organizationId: orgId, email: 'eve@example.com', role: 'admin' },
    })
    const promoteCarolToAdmin = await hr.browser.json<{ code: string }>(
      '/organization/update-member-role',
      { body: { organizationId: orgId, memberId: carolMemberId, role: 'admin' } },
    )
    const demoteDan = await hr.browser.json<{ code: string }>('/organization/update-member-role', {
      body: { organizationId: orgId, memberId: danMemberId, role: 'member' },
    })
    const selfChange = await hr.browser.json<{ code: string }>('/organization/update-member-role', {
      body: { organizationId: orgId, memberId: hrMemberId, role: 'member' },
    })
    const inviteMemberOk = await hr.browser.json('/organization/invite-member', {
      body: { organizationId: orgId, email: 'frank@example.com', role: 'member' },
    })

    expect(inviteAdmin.status).toBe(403)
    expect(promoteCarolToAdmin.status).toBe(403)
    expect(demoteDan.status).toBe(403)
    expect(selfChange.status).toBe(403)
    expect(inviteMemberOk.status).toBe(200)
  })

  it('normalizes cross-tenant cancelInvitation to INVITATION_NOT_FOUND', async () => {
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const bob = await setup.person('Bob')
    const acme = await setup.createOrg(ada.browser, 'Acme')
    await setup.createOrg(bob.browser, 'Globex')
    const inv = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId: acme, email: 'x@example.com', role: 'member' },
    })

    const crossTenant = await bob.browser.json<{ code: string }>(
      '/organization/cancel-invitation',
      {
        body: { invitationId: inv.data.id },
      },
    )
    const missing = await bob.browser.json<{ code: string }>('/organization/cancel-invitation', {
      body: { invitationId: 'nonexistent-id' },
    })

    expect(crossTenant.status).toBe(404)
    expect(crossTenant.data.code).toBe('INVITATION_NOT_FOUND')
    expect(missing.data.code).toBe('INVITATION_NOT_FOUND')
  })
})

describe('F-07: atomic takeFromBudget under concurrent brute force', () => {
  it('never grants more than max tokens across parallel callers', async () => {
    const { auth } = pluginAuth([twoFactor()])
    const ctx = await auth.$context
    const results = await Promise.all(
      Array.from({ length: 20 }, () => takeFromBudget(ctx, 'concurrent-key', 5, 60)),
    )
    expect(results.filter(Boolean).length).toBeLessThanOrEqual(5)
    expect(results.filter(Boolean).length).toBeGreaterThanOrEqual(1)
  })
})

describe('F-08: 2FA re-auth, confirm throttling & default step-up paths', () => {
  it('rejects disable, backup regen, and re-enable without password or step-up even on fresh session', async () => {
    const { auth } = pluginAuth([twoFactor()], { rateLimit: { enabled: false } })
    const browser = await signedUp(auth)
    await enableTotp(browser)

    const disableNoProof = await browser.json<{ code: string }>('/two-factor/disable', { body: {} })
    const regenNoProof = await browser.json<{ code: string }>('/two-factor/generate-backup-codes', {
      body: {},
    })
    const reenableNoProof = await browser.json<{ code: string }>('/two-factor/enable', { body: {} })

    expect(disableNoProof.status).toBe(403)
    expect(disableNoProof.data.code).toBe('STEP_UP_REQUIRED')
    expect(regenNoProof.data.code).toBe('STEP_UP_REQUIRED')
    expect(reenableNoProof.data.code).toBe('STEP_UP_REQUIRED')
  })

  it('rate-limits confirmTwoFactor via takeFromBudget after 5 attempts', async () => {
    const { auth } = pluginAuth([twoFactor()], { rateLimit: { enabled: false } })
    const browser = await signedUp(auth)
    await browser.call('/two-factor/enable', { body: { password: PASSWORD } })
    const statuses: number[] = []
    for (let i = 0; i < 6; i++) {
      statuses.push(
        (await browser.call('/two-factor/confirm', { body: { code: '000000' } })).status,
      )
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
    expect(statuses[5]).toBe(429)
  })

  it('guards /change-password and /two-factor/* sensitive routes when stepUp is enabled', async () => {
    const { auth } = pluginAuth([twoFactor({ stepUp: true })], { rateLimit: { enabled: false } })
    const browser = await signedUp(auth)
    await enableTotp(browser)

    const changePw = await browser.json<{ code: string }>('/change-password', {
      body: { currentPassword: PASSWORD, newPassword: 'a brand new long passphrase' },
    })
    const disable = await browser.json<{ code: string }>('/two-factor/disable', {
      body: { password: PASSWORD },
    })
    const regen = await browser.json<{ code: string }>('/two-factor/generate-backup-codes', {
      body: { password: PASSWORD },
    })

    expect(changePw.data.code).toBe('STEP_UP_REQUIRED')
    expect(disable.data.code).toBe('STEP_UP_REQUIRED')
    expect(regen.data.code).toBe('STEP_UP_REQUIRED')
  })
})
