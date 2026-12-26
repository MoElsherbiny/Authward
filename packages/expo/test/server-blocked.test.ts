import type { AuthPlugin } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { createPkcePair, webCrypto } from '../src/index'
import { expo } from '../src/server'
import { browserFlow, expoAuth, post } from './harness'

describe('expo and users who may not sign in', () => {
  it('gives no session to a user blocked between the browser step and the exchange', async () => {
    // Arrange
    let blocked = false
    const gate: AuthPlugin = {
      id: 'gate',
      signIn: { assess: () => (blocked ? { action: 'block', reason: 'banned' } : undefined) },
    }
    const { auth, gh } = expoAuth()
    const context = await auth.$context
    ;(context.resolved.plugins as AuthPlugin[]).push(gate)
    const pair = await createPkcePair(webCrypto())
    const flow = await browserFlow(auth, gh, { challenge: pair.challenge })
    const code = new URL(flow.appLink).searchParams.get('code')
    blocked = true

    // Act
    const exchange = await post(auth, '/expo/exchange', { code, verifier: pair.verifier })

    // Assert
    expect(exchange.status).toBe(403)
    expect(exchange.headers.get('set-auth-token')).toBeNull()
  })

  it('cannot turn an impersonation session into an app session', () => {
    // Assert: the admin plugin refuses every endpoint with this mark while impersonating.
    expect(expo().endpoints?.expoFinish.config.blockImpersonation).toBe(true)
  })
})
