import { describe, expect, it } from 'vitest'
import {
  deepLinkReceiver,
  type OAuthPluginModule,
  oauthPluginReceiver,
  type StrongholdStore,
  strongholdTokens,
} from '../src/tauri'

function deepLinks() {
  const handlers = new Set<(urls: string[]) => void>()
  return {
    onOpenUrl: async (handler: (urls: string[]) => void) => {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    send: (...urls: string[]) => {
      for (const handler of handlers) handler(urls)
    },
    size: () => handlers.size,
  }
}

function oauthPlugin(): OAuthPluginModule & { send(url: string): void; cancelled: number[] } {
  const handlers = new Set<(url: string) => void>()
  const cancelled: number[] = []
  return {
    cancelled,
    start: async () => 49152,
    cancel: async (port) => void cancelled.push(port),
    onUrl: async (handler) => {
      handlers.add(handler)
      return () => handlers.delete(handler)
    },
    send: (url) => {
      for (const handler of handlers) handler(url)
    },
  }
}

describe('deepLinkReceiver', () => {
  it('ignores other links and resolves with the app link, then stops listening', async () => {
    // Arrange
    const links = deepLinks()
    const pending = await deepLinkReceiver({
      callbackURL: 'myapp://auth/callback',
      onOpenUrl: links.onOpenUrl,
    }).start()

    // Act
    links.send('myapp://settings', 'otherapp://auth/callback?code=evil')
    links.send('myapp://auth/callback?code=good')
    const returned = await pending.wait()

    // Assert
    expect(returned).toBe('myapp://auth/callback?code=good')
    expect(links.size()).toBe(0)
  })
})

describe('oauthPluginReceiver', () => {
  it('builds a loopback link with a random path and accepts only that path', async () => {
    // Arrange
    const plugin = oauthPlugin()
    const pending = await oauthPluginReceiver(plugin).start()

    // Act
    plugin.send('http://127.0.0.1:49152/auth/callback/guess?code=evil')
    plugin.send(`${pending.callbackURL}?code=good`)
    const returned = await pending.wait()
    await Promise.resolve()

    // Assert
    expect(pending.callbackURL).toMatch(/^http:\/\/127\.0\.0\.1:49152\/auth\/callback\/[\w-]{22}$/)
    expect(returned).toBe(`${pending.callbackURL}?code=good`)
    expect(plugin.cancelled).toEqual([49152])
  })
})

describe('strongholdTokens', () => {
  it('stores, reads and clears the token, saving the vault each time', async () => {
    // Arrange
    const vault = new Map<string, Uint8Array>()
    let saves = 0
    const store: StrongholdStore = {
      get: async (key) => vault.get(key) ?? null,
      insert: async (key, value) => void vault.set(key, Uint8Array.from(value)),
      remove: async (key) => {
        const value = vault.get(key) ?? null
        vault.delete(key)
        return value
      },
    }
    const tokens = strongholdTokens(store, { save: async () => void saves++ })

    // Act
    await tokens.set('tok-123')
    const read = await strongholdTokens(store, { save: async () => {} }).get()
    await tokens.clear()

    // Assert
    expect(read).toBe('tok-123')
    expect(await tokens.get()).toBeNull()
    expect(vault.size).toBe(0)
    expect(saves).toBe(2)
  })

  it('persists and removes client state under key.state and saves the vault', async () => {
    const vault = new Map<string, Uint8Array>()
    let saves = 0
    const store: StrongholdStore = {
      get: async (key) => vault.get(key) ?? null,
      insert: async (key, value) => void vault.set(key, Uint8Array.from(value)),
      remove: async (key) => {
        const value = vault.get(key) ?? null
        vault.delete(key)
        return value
      },
    }
    const tokens = strongholdTokens(store, {
      key: 'custom.token',
      save: async () => void saves++,
    })

    await tokens.set('tok-1')
    await tokens.setState?.('{"trusted":true}')
    expect(vault.has('custom.token.state')).toBe(true)
    expect(await tokens.getState?.()).toBe('{"trusted":true}')
    expect(saves).toBe(2)

    await tokens.clear()
    expect(await tokens.getState?.()).toBe('{"trusted":true}')
    expect(saves).toBe(3)

    await tokens.setState?.(null)
    expect(await tokens.getState?.()).toBeNull()
    expect(vault.has('custom.token.state')).toBe(false)
    expect(saves).toBe(4)
  })
})
