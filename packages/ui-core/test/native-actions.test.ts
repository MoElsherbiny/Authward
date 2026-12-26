import { describe, expect, it, vi } from 'vitest'
import { linkedAccountsFlow, magicLinkFlow, signInOptionsFlow, ssoFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

describe('sign-ins an app finishes by itself', () => {
  it('ends a provider sign-in in the app, with no page to open', async () => {
    // Arrange
    const client = fakeClient()
    const signInSocial = vi.fn(async () => ok({ session: { id: 's1' } }))
    const flow = signInOptionsFlow(client, { signInSocial })
    // Act
    const url = await flow.social('github')
    // Assert
    expect(url).toBeNull()
    expect(signInSocial).toHaveBeenCalledWith('github')
    expect(flow.get().step).toBe('done')
    expect(client.requests).toEqual([])
  })

  it('goes on to the second step, and says when someone closed the browser', async () => {
    // Arrange
    const answers = [ok({ challenge: 'totp', methods: ['totp'] }), fail('SIGN_IN_CANCELLED', 0)]
    const signInSocial = async () => answers.shift() ?? ok({})
    const flow = signInOptionsFlow(fakeClient(), { signInSocial })
    // Act
    await flow.social('github')
    const challenged = flow.get()
    flow.reset()
    await flow.social('github')
    // Assert
    expect(challenged.step).toBe('two-factor')
    expect(challenged.data?.method).toBe('totp')
    expect(flow.get().error?.message).toBe('errors.accessDenied')
  })

  it('ends a single sign-on in the app', async () => {
    // Arrange
    const signInSso = vi.fn(async () => ok({ session: { id: 's1' } }))
    const flow = ssoFlow(fakeClient(), { signInSso, email: ' ada@acme.test ' })
    // Act
    const url = await flow.submit()
    // Assert
    expect(url).toBeNull()
    expect(signInSso).toHaveBeenCalledWith('ada@acme.test')
    expect(flow.get().step).toBe('done')
  })

  it('sends a magic link that opens the app', async () => {
    // Arrange
    const client = fakeClient()
    const signInMagicLink = vi.fn(async () => ok({ status: true }))
    const flow = magicLinkFlow(client, { signInMagicLink, email: 'ada@acme.test' })
    // Act
    await flow.submit()
    // Assert
    expect(signInMagicLink).toHaveBeenCalledWith({ email: 'ada@acme.test' })
    expect(flow.get().step).toBe('sent')
    expect(client.requests).toEqual([])
  })

  it('connects a provider in the app and loads the list again', async () => {
    // Arrange
    const client = fakeClient()
    const account = { id: 'a1', providerId: 'github', accountId: '1' }
    client.reply('/list-accounts', ok([account]))
    const linkSocial = vi.fn(async () => ok({ status: true }))
    const flow = linkedAccountsFlow(client, { linkSocial })
    // Act
    const url = await flow.link('github')
    // Assert
    expect(url).toBeNull()
    expect(linkSocial).toHaveBeenCalledWith('github')
    expect(flow.get().items.map((item) => item.providerId)).toEqual(['github'])
  })
})
