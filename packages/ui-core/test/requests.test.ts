import { describe, expect, it, vi } from 'vitest'
import {
  acceptInvitationFlow,
  consentFlow,
  deviceApprovalFlow,
  handOffURL,
  logoutFlow,
  setPasswordFlow,
  stepUpFlow,
  stepUpGate,
} from '../src'
import { fail, fakeClient, ok } from './fake-client'

const CONSENT = {
  clientId: 'agoc_1',
  clientName: 'Notes',
  verified: false,
  clientHost: 'notes.example',
  scopes: ['openid', 7],
  redirectKind: 'loopback',
  redirectOrigin: 'http://127.0.0.1:8976',
  somethingNew: true,
}

describe('consentFlow', () => {
  it('shows who asks and sends the browser on after either answer', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/oidc/consent', ok(CONSENT))
    client.reply('/oidc/consent', ok({ redirectTo: 'com.example.app:/cb?error=access_denied' }))
    const flow = consentFlow(client, { consentRequest: 'req_1' })
    // Act
    await flow.load()
    const shown = flow.get().data
    const url = await flow.deny()
    // Assert
    expect(shown).toEqual({
      clientName: 'Notes',
      verified: false,
      clientHost: 'notes.example',
      scopes: ['openid'],
      resource: null,
      redirectOrigin: 'http://127.0.0.1:8976',
      onDevice: true,
    })
    expect(client.requests[0]?.query).toEqual({ consent_request: 'req_1' })
    expect(client.requests[1]?.body).toEqual({ consentRequest: 'req_1', accept: false })
    expect(url).toBe('com.example.app:/cb?error=access_denied')
    expect(flow.get().step).toBe('done')
  })

  it.each([
    [fail('UNAUTHORIZED', 401), 'sign-in'],
    [fail('INVALID_TOKEN'), 'invalid'],
    [fail('NETWORK_ERROR', 0), 'error'],
    [ok({}), 'invalid'],
  ])('turns %o into the step %s', async (answer, step) => {
    // Arrange
    const client = fakeClient()
    client.reply('/oidc/consent', answer)
    const flow = consentFlow(client, { consentRequest: 'req_1' })
    // Act
    await flow.load()
    // Assert
    expect(flow.get().step).toBe(step)
  })

  it('sends nothing for a malformed request', async () => {
    // Arrange
    const client = fakeClient()
    // Act
    await consentFlow(client, { consentRequest: 'a b<' }).load()
    // Assert
    expect(client.requests).toHaveLength(0)
  })

  it.each(['javascript:alert(1)', ' data:text/html,x', 'java\nscript:x', '/relative', 5])(
    'never goes on to %s',
    (value) => {
      expect(handOffURL(value)).toBeNull()
    },
  )
})

describe('logoutFlow', () => {
  it('signs out for the app and tells the session store', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/oidc/logout/confirm', ok({ clientName: null, redirectOrigin: null }))
    client.reply('/oidc/logout/confirm', ok({ redirectTo: 'https://notes.example/bye' }))
    const flow = logoutFlow(client, { logoutRequest: 'out_1' })
    // Act
    await flow.load()
    const url = await flow.confirm()
    // Assert
    expect(url).toBe('https://notes.example/bye')
    expect(client.requests[1]?.body).toEqual({ logout_request: 'out_1' })
    expect(client.sessionChanges()).toBe(1)
  })
})

describe('deviceApprovalFlow', () => {
  it('fills the code in from the link but asks before it looks it up', async () => {
    // Arrange
    const client = fakeClient()
    const requestedAt = '2026-12-24T10:00:00.000Z'
    client.reply('/device', ok({ clientName: 'Acme CLI', requestedAt, userAgent: 'acme-cli/2.1' }))
    const flow = deviceApprovalFlow(client, { userCode: 'wdjbmjht' })
    // Act
    const start = flow.get()
    await flow.submitCode()
    const review = flow.get()
    await flow.approve()
    // Assert
    expect([start.step, start.values.userCode]).toEqual(['code', 'WDJB-MJHT'])
    expect(review.data).toEqual({
      userCode: 'WDJB-MJHT',
      clientName: 'Acme CLI',
      requestedAt: new Date(requestedAt),
      ipAddress: null,
      program: 'acme-cli/2.1',
    })
    expect(client.requests.at(-1)).toMatchObject({
      path: '/device/approve',
      body: { userCode: 'WDJBMJHT' },
    })
    expect(flow.get().step).toBe('approved')
  })

  it('goes back to the code when it is no longer good', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/device', ok({ clientName: 'TV' }))
    client.reply('/device/deny', fail('INVALID_TOKEN'))
    const flow = deviceApprovalFlow(client, { userCode: 'WDJBMJHT' })
    await flow.submitCode()
    // Act
    await flow.deny()
    // Assert
    expect(flow.get()).toMatchObject({
      step: 'code',
      error: { message: 'errors.invalidUserCode' },
    })
  })
})

describe('acceptInvitationFlow', () => {
  it.each([
    [fail('UNAUTHORIZED', 401), 'sign-in'],
    [fail('INVITATION_NOT_FOUND', 404), 'invalid'],
    [fail('TOO_MANY_REQUESTS', 429, { retryAfter: 5 }), 'error'],
    [fail('INTERNAL_ERROR', 500), 'error'],
  ])('turns %o into the step %s, and can be tried again', async (answer, step) => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', answer)
    client.reply(
      '/organization/get-invitation',
      ok({ status: 'pending', organizationName: 'Acme', role: 'member' }),
    )
    const flow = acceptInvitationFlow(client, { invitationId: 'inv_1' })
    // Act
    await flow.load()
    const first = flow.get().step
    await flow.load()
    // Assert
    expect([first, flow.get().step]).toEqual([step, 'ready'])
  })
})

describe('stepUpGate', () => {
  it('holds a call until the person confirms, then sends it again', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/create', fail('STEP_UP_REQUIRED', 403))
    client.reply('/api-key/create', ok({ key: 'k' }))
    const gate = stepUpGate(client)
    const prompt = stepUpFlow(gate.client)
    prompt.setField('code', '123456')
    // Act
    const call = gate.client.$fetch({ path: '/api-key/create', method: 'POST' })
    await vi.waitFor(() => expect(gate.need.get()).toBe('code'))
    await prompt.submit()
    gate.confirmed()
    const result = await call
    // Assert
    expect(result.data).toEqual({ key: 'k' })
    expect(gate.need.get()).toBeNull()
    expect(client.requests.map((r) => r.path)).toEqual([
      '/api-key/create',
      '/two-factor/step-up',
      '/api-key/create',
    ])
  })

  it('gives the refusal back when the person cancels, and covers calls outside $fetch', async () => {
    // Arrange
    const gate = stepUpGate(fakeClient())
    // Act
    const call = gate.client.$confirm?.(async () => fail('SESSION_NOT_FRESH', 403))
    await vi.waitFor(() => expect(gate.need.get()).toBe('sign-in'))
    gate.cancel()
    // Assert
    expect((await call)?.error?.code).toBe('SESSION_NOT_FRESH')
  })
})

describe('setPasswordFlow', () => {
  it('sets a first password and empties the fields', async () => {
    // Arrange
    const client = fakeClient()
    const flow = setPasswordFlow(client, { minPasswordLength: 8 })
    flow.setField('newPassword', 'long enough')
    // Act
    const early = await flow.submit()
    flow.setField('confirmPassword', 'long enough')
    await flow.submit()
    // Assert
    expect(early).toBe(false)
    expect(client.requests).toMatchObject([
      { path: '/set-password', body: { newPassword: 'long enough' } },
    ])
    expect(flow.get()).toMatchObject({ step: 'done', values: { newPassword: '' } })
  })
})
