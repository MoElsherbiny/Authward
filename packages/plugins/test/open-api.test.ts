import { describe, expect, it } from 'vitest'
import { apiKey } from '../src/api-key/index'
import { openApi } from '../src/open-api/index'
import { BASE, Browser, pluginAuth } from './fixtures/harness'

type Operation = {
  operationId: string
  parameters?: { name: string; in: string; required: boolean }[]
  requestBody?: { content: { 'application/json': { schema: { required?: string[] } } } }
}
type Document = {
  openapi: string
  servers: { url: string }[]
  paths: Record<string, Record<string, Operation>>
}

describe('open api', () => {
  it('describes core and plugin routes with their inputs, and leaves out server-only ones', async () => {
    // Arrange
    const { auth } = pluginAuth([apiKey(), openApi()])

    // Act
    const { status, data } = await new Browser(auth).json<Document>('/openapi.json')

    // Assert
    expect(status).toBe(200)
    expect(data.openapi).toBe('3.1.0')
    expect(data.servers).toEqual([{ url: `${BASE}/api/auth` }])
    const signIn = data.paths['/sign-in/email']?.post
    expect(signIn?.requestBody?.content['application/json'].schema.required).toEqual(
      expect.arrayContaining(['email', 'password']),
    )
    expect(data.paths['/reset-password/{token}']?.get?.parameters).toContainEqual(
      expect.objectContaining({ name: 'token', in: 'path', required: true }),
    )
    expect(data.paths['/api-key/create']?.post?.operationId).toBe('createApiKey')
    const names = Object.values(data.paths).flatMap((methods) =>
      Object.values(methods).map((operation) => operation.operationId),
    )
    expect(names).not.toContain('verifyApiKey')
    expect(names).not.toContain('purgeExpired')
  })

  it('answers like a missing route to a caller that is not allowed', async () => {
    // Arrange
    const { auth } = pluginAuth([openApi({ allow: () => false })])

    // Act
    const { status } = await new Browser(auth).json('/openapi.json')

    // Assert
    expect(status).toBe(404)
  })

  it('memoizes paths and components per auth instance while updating servers url per request', async () => {
    // Arrange
    const { auth } = pluginAuth([apiKey(), openApi()], {
      baseURL: { allowed: ['http://one.test', 'http://two.test'], fallback: BASE },
    })

    // Act
    const doc1 = await auth.api.openApiDocument({
      request: new Request('http://one.test/api/auth/openapi.json'),
    })
    const doc2 = await auth.api.openApiDocument({
      request: new Request('http://two.test/api/auth/openapi.json'),
    })

    // Assert: same cached paths/components object references, distinct request servers URL
    expect(doc2.paths).toBe(doc1.paths)
    expect(doc2.components).toBe(doc1.components)
    expect(doc1.servers).toEqual([{ url: 'http://one.test/api/auth' }])
    expect(doc2.servers).toEqual([{ url: 'http://two.test/api/auth' }])
  })
})
