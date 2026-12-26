import { describe, expect, it } from 'vitest'
import { jwtClient } from '../src/client'

describe('jwtClient', () => {
  it('reads /token, /jwks and the OpenID apps list with GET', () => {
    // Act
    const plugin = jwtClient()

    // Assert
    expect(plugin.pathMethods).toEqual({ '/token': 'GET', '/jwks': 'GET', '/oidc/consents': 'GET' })
  })
})
