import { describe, expect, it } from 'vitest'
import { AuthwardError } from '../domain/errors'
import { createEndpoint } from './endpoint'
import { createRouter } from './router'

const list = createEndpoint('/items', { method: 'GET' }, () => [])
const add = createEndpoint('/items', { method: 'POST' }, () => null)
const one = createEndpoint('/items/:id', { method: 'GET' }, () => null)
const latest = createEndpoint('/items/latest', { method: 'GET' }, () => null)
const secret = createEndpoint('/internal', { method: 'GET', serverOnly: true }, () => null)

describe('createRouter', () => {
  const route = createRouter({ list, add, one, latest, secret })

  it('finds an endpoint by method and path', () => {
    // Act
    const match = route('POST', '/items')

    // Assert
    expect(match).toEqual({ kind: 'found', endpoint: add, params: {} })
  })

  it('captures and decodes path parameters', () => {
    // Act
    const match = route('get', '/items/a%20b')

    // Assert
    expect(match).toEqual({ kind: 'found', endpoint: one, params: { id: 'a b' } })
  })

  it('prefers a static route over a parameter route', () => {
    // Act
    const match = route('GET', '/items/latest')

    // Assert
    expect(match.kind === 'found' && match.endpoint).toBe(latest)
  })

  it('lists the allowed methods when the method is wrong', () => {
    // Act
    const match = route('DELETE', '/items')

    // Assert
    expect(match).toEqual({ kind: 'method-not-allowed', allowed: ['GET', 'POST'], cors: [] })
  })

  it('never routes server-only endpoints', () => {
    // Act
    const match = route('GET', '/internal')

    // Assert
    expect(match).toEqual({ kind: 'not-found' })
  })

  it('rejects two endpoints with the same method and path', () => {
    // Arrange
    const twin = createEndpoint('/items', { method: 'GET' }, () => [])

    // Act
    const act = () => createRouter({ list, twin })

    // Assert
    expect(act).toThrow(AuthwardError)
    expect(act).toThrow(/GET \/items/)
  })

  it('rejects route-shape collisions with different param names for the same method', () => {
    // Arrange
    const otherOne = createEndpoint('/items/:itemId', { method: 'GET' }, () => null)

    // Act
    const act = () => createRouter({ one, otherOne })

    // Assert
    expect(act).toThrow(AuthwardError)
  })

  it('allows different methods on the same route shape with different param names', () => {
    // Arrange
    const updateOne = createEndpoint('/items/:itemId', { method: 'POST' }, () => null)
    const shaped = createRouter({ one, updateOne })

    // Act
    const getMatch = shaped('GET', '/items/42')
    const postMatch = shaped('POST', '/items/42')
    const delMatch = shaped('DELETE', '/items/42')

    // Assert
    expect(getMatch).toEqual({ kind: 'found', endpoint: one, params: { id: '42' } })
    expect(postMatch).toEqual({ kind: 'found', endpoint: updateOne, params: { itemId: '42' } })
    expect(delMatch).toEqual({ kind: 'method-not-allowed', allowed: ['GET', 'POST'], cors: [] })
  })

  it('rejects non-canonical repeated slashes and trailing slashes except root', () => {
    // Arrange
    const root = createEndpoint('/', { method: 'GET' }, () => 'root')
    const withRoot = createRouter({ root, list, one })

    // Act & Assert
    expect(withRoot('GET', '/')).toEqual({ kind: 'found', endpoint: root, params: {} })
    expect(withRoot('GET', '//items')).toEqual({ kind: 'not-found' })
    expect(withRoot('GET', '/items//123')).toEqual({ kind: 'not-found' })
    expect(withRoot('GET', '/items/')).toEqual({ kind: 'not-found' })
    expect(withRoot('GET', '//')).toEqual({ kind: 'not-found' })
  })

  it('throws BAD_REQUEST on malformed percent-encoding in path parameters', () => {
    // Act
    const act = () => route('GET', '/items/%E0%A4%A')

    // Assert
    expect(act).toThrow(expect.objectContaining({ code: 'BAD_REQUEST', status: 400 }))
  })

  it('rejects an endpoint path without a leading slash', () => {
    // Act
    const act = () => createEndpoint('items', { method: 'GET' }, () => null)

    // Assert
    expect(act).toThrow(/must start with "\/"/)
  })
})
