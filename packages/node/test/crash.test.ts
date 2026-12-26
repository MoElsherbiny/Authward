import { createServer, type Server } from 'node:http'
import { type AddressInfo, connect } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { toNodeHandler } from '../src'

const servers: Server[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

/** A server whose handler echoes the URL it was given, and records any escaped rejection. */
async function start() {
  const rejections: unknown[] = []
  const handler = toNodeHandler({
    handler: async (request) => {
      if (request.url.endsWith('/boom')) throw new Error('secret detail')
      return new Response(request.url)
    },
  })
  const server = createServer((request, response) => {
    handler(request, response).catch((error: unknown) => rejections.push(error))
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { port: (server.address() as AddressInfo).port, rejections }
}

/** Sends raw bytes, so the request line can be anything, and reads the answer. */
function raw(port: number, text: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => socket.write(text))
    let answer = ''
    socket.on('data', (chunk) => {
      answer += chunk.toString()
    })
    socket.on('end', () => resolve(answer))
    socket.on('error', reject)
  })
}
const get = (target: string, method = 'GET') =>
  `${method} ${target} HTTP/1.1\r\nHost: app.test\r\nConnection: close\r\n\r\n`

describe('requests that try to crash or fool the server', () => {
  it.each([
    ['a URL that cannot be parsed', get('http://['), 400],
    ['TRACE, which Web requests refuse', get('/x', 'TRACE'), 405],
    ['a handler that throws', get('/boom'), 500],
  ])('answers %s instead of rejecting', async (_name, text, status) => {
    // Arrange
    const { port, rejections } = await start()

    // Act
    const answer = await raw(port, text)

    // Assert
    expect(answer).toContain(`HTTP/1.1 ${status}`)
    expect(answer).not.toContain('secret detail')
    expect(rejections).toEqual([])
  })

  it('survives a body that is cut off', async () => {
    // Arrange
    const { port, rejections } = await start()
    const socket = connect(port, '127.0.0.1')
    await new Promise((resolve) => socket.on('connect', resolve))

    // Act
    socket.write('POST /x HTTP/1.1\r\nHost: app.test\r\nContent-Length: 100\r\n\r\npart')
    await new Promise((resolve) => setTimeout(resolve, 50))
    socket.destroy()
    await new Promise((resolve) => setTimeout(resolve, 50))
    const after = await raw(port, get('/ok'))

    // Assert
    expect(rejections).toEqual([])
    expect(after).toContain('HTTP/1.1 200')
  })

  it.each(['//evil.test/api', 'http://evil.test/api'])(
    'never takes the host from the path: %s',
    async (target) => {
      // Arrange
      const { port } = await start()

      // Act
      const answer = await raw(port, get(target))

      // Assert
      expect(answer).toContain('http://app.test/')
      expect(answer).not.toContain('http://evil.test')
    },
  )
})
