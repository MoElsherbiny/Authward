import { describe, expect, it } from 'vitest'
import { newWebhookSecret, signWebhook, verifyWebhook } from '../../src/index'

const NOW = 1_766_400_000_000
const timestamp = Math.floor(NOW / 1000)

async function signed(secrets: string[], body = '{"type":"user.created"}', at = timestamp) {
  const signature = await signWebhook({ secrets, id: 'msg_1', timestamp: at, body })
  const headers = new Headers({
    'webhook-id': 'msg_1',
    'webhook-timestamp': String(at),
    'webhook-signature': signature,
  })
  return { headers, body, signature }
}

describe('webhook signatures', () => {
  it('verifies a body signed with the same secret', async () => {
    // Arrange
    const secret = newWebhookSecret()
    const request = await signed([secret])

    // Act
    const valid = await verifyWebhook(secret, request, { now: NOW })

    // Assert
    expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/)
    expect(request.signature).toMatch(/^v1,[A-Za-z0-9+/]+=*$/)
    expect(valid).toBe(true)
  })

  it('refuses a changed body, another secret, or a missing header', async () => {
    // Arrange
    const secret = newWebhookSecret()
    const request = await signed([secret])
    const noId = new Headers(request.headers)
    noId.delete('webhook-id')

    // Act
    const changed = await verifyWebhook(secret, { ...request, body: '{"type":"x"}' }, { now: NOW })
    const otherSecret = await verifyWebhook(newWebhookSecret(), request, { now: NOW })
    const missing = await verifyWebhook(secret, { headers: noId, body: request.body }, { now: NOW })

    // Assert
    expect([changed, otherSecret, missing]).toEqual([false, false, false])
  })

  it('refuses old or future timestamps, so a captured request cannot be replayed later', async () => {
    // Arrange
    const secret = newWebhookSecret()
    const old = await signed([secret], '{}', timestamp - 301)
    const future = await signed([secret], '{}', timestamp + 301)
    const recent = await signed([secret], '{}', timestamp - 299)

    // Act
    const results = await Promise.all(
      [old, future, recent].map((request) => verifyWebhook(secret, request, { now: NOW })),
    )

    // Assert
    expect(results).toEqual([false, false, true])
  })

  it('sends one signature per secret while a secret rotates, and either verifies', async () => {
    // Arrange
    const current = newWebhookSecret()
    const previous = newWebhookSecret()

    // Act
    const request = await signed([current, previous])

    // Assert
    expect(request.signature.split(' ')).toHaveLength(2)
    expect(await verifyWebhook(current, request, { now: NOW })).toBe(true)
    expect(await verifyWebhook(previous, request, { now: NOW })).toBe(true)
  })

  it('refuses a secret too short to be safe', async () => {
    // Arrange
    const short = `whsec_${btoa('short')}`

    // Act
    const signature = await signWebhook({ secrets: [short], id: 'msg_1', timestamp, body: '{}' })

    // Assert
    expect(signature).toBe('')
  })
})
