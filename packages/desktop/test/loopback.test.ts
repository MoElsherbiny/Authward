import { Server } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import { loopbackReceiver } from '../src/electron'

describe('loopbackReceiver', () => {
  it('listens on 127.0.0.1 with an unguessable path and hands back the full link once', async () => {
    // Arrange
    const pending = await loopbackReceiver().start()
    const url = new URL(pending.callbackURL)

    // Act
    const page = await fetch(`${pending.callbackURL}?code=abc&state=1`)
    const returned = await pending.wait()

    // Assert
    expect(url.hostname).toBe('127.0.0.1')
    expect(url.port).not.toBe('')
    expect(url.pathname).toMatch(/^\/auth\/callback\/[A-Za-z0-9_-]{22}$/)
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(returned).toBe(`${pending.callbackURL}?code=abc&state=1`)
  })

  it('answers 404 to other paths and methods, and keeps waiting for the real one', async () => {
    // Arrange
    const pending = await loopbackReceiver().start()
    const origin = new URL(pending.callbackURL).origin

    // Act
    const guess = await fetch(`${origin}/auth/callback/guess?code=evil`)
    const post = await fetch(pending.callbackURL, { method: 'POST', body: 'code=evil' })
    await fetch(`${pending.callbackURL}?code=good`)

    // Assert
    expect(guess.status).toBe(404)
    expect(post.status).toBe(404)
    expect(await pending.wait()).toBe(`${pending.callbackURL}?code=good`)
  })

  it('stops listening after the first answer', async () => {
    // Arrange
    const pending = await loopbackReceiver().start()
    await fetch(`${pending.callbackURL}?code=one`)
    await pending.wait()
    await new Promise((resolve) => setTimeout(resolve, 20))

    // Act
    const second = await fetch(`${pending.callbackURL}?code=two`).catch(() => null)

    // Assert
    expect(second).toBeNull()
  })

  it('gives up with null after the timeout, and on close', async () => {
    // Arrange
    const timed = await loopbackReceiver({ timeout: 0.05 }).start()
    const closed = await loopbackReceiver().start()

    // Act
    closed.close()

    // Assert
    expect(await timed.wait()).toBeNull()
    expect(await closed.wait()).toBeNull()
  })

  it('escapes the custom page text', async () => {
    // Arrange
    const pending = await loopbackReceiver({ message: '<script>x</script>' }).start()

    // Act
    const body = await (await fetch(pending.callbackURL)).text()

    // Assert
    expect(body).not.toContain('<script>')
    expect(body).toContain('&#60;script&#62;')
  })
})

describe('loopbackReceiver and DNS rebinding', () => {
  it('turns away a request that names another host', async () => {
    // Arrange
    const { request } = await import('node:http')
    const pending = await loopbackReceiver({ timeout: 0.3 }).start()
    const url = new URL(pending.callbackURL)

    // Act
    const status = await new Promise<number | undefined>((resolve) => {
      request(
        {
          host: '127.0.0.1',
          port: url.port,
          path: `${url.pathname}?code=evil`,
          headers: { host: 'evil.test' },
        },
        (res) => resolve(res.statusCode),
      ).end()
    })

    // Assert
    expect(status).toBe(404)
    expect(await pending.wait()).toBeNull()
  })
})

describe('loopbackReceiver and broken requests', () => {
  it.each(['//', 'http://[', '\\', '/%'])('survives a request for %s', async (target) => {
    // Arrange
    const { connect } = await import('node:net')
    const pending = await loopbackReceiver({ timeout: 5 }).start()
    const url = new URL(pending.callbackURL)

    // Act
    const answer = await new Promise<string>((resolve) => {
      let text = ''
      const socket = connect(Number(url.port), '127.0.0.1', () => {
        socket.write(`GET ${target} HTTP/1.1\r\nHost: ${url.host}\r\nConnection: close\r\n\r\n`)
      })
      socket.on('data', (data) => {
        text += data.toString()
      })
      socket.on('close', () => resolve(text))
    })
    await fetch(`${pending.callbackURL}?code=good`)

    // Assert
    expect(answer).toMatch(/^HTTP\/1\.1 40[04]/)
    expect(await pending.wait()).toBe(`${pending.callbackURL}?code=good`)
  })

  it('handles post-listen server errors without crashing and closes cleanly', async () => {
    const servers: Server[] = []
    const origListen = Server.prototype.listen
    const listenSpy = vi.spyOn(Server.prototype, 'listen').mockImplementation(function (
      this: Server,
      ...args: unknown[]
    ) {
      servers.push(this)
      return (origListen as (...rest: unknown[]) => Server).apply(this, args)
    })

    try {
      const pending = await loopbackReceiver({ timeout: 5 }).start()
      const server = servers[0]
      expect(server).toBeDefined()

      // Emit two post-listen errors: without a persistent error listener the second throws uncaught.
      expect(() => server?.emit('error', new Error('socket failure 1'))).not.toThrow()
      expect(() => server?.emit('error', new Error('socket failure 2'))).not.toThrow()
      expect(await pending.wait()).toBeNull()
    } finally {
      listenSpy.mockRestore()
    }
  })
})
