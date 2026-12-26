import { AuthwardError } from '../domain/errors'
import type { AnyEndpoint, EndpointRecord, HttpMethod } from './endpoint'

/** The result of matching a request against the routes. */
export type RouteMatch =
  | {
      readonly kind: 'found'
      readonly endpoint: AnyEndpoint
      readonly params: Record<string, string>
    }
  | {
      readonly kind: 'method-not-allowed'
      readonly allowed: readonly HttpMethod[]
      /** The methods other sites may call, for a preflight. */
      readonly cors: readonly HttpMethod[]
    }
  | { readonly kind: 'not-found' }

interface RouteMethod {
  readonly endpoint: AnyEndpoint
  readonly segments: readonly string[]
}

interface Route {
  readonly shape: readonly string[]
  readonly methods: Map<HttpMethod, RouteMethod>
}

function splitPattern(path: string): string[] {
  return path.split('/').filter(Boolean)
}

function splitRequestPath(path: string): string[] | null {
  if (path !== '/' && (path.endsWith('/') || path.includes('//'))) return null
  return path.split('/').filter(Boolean)
}

function shapeOf(segments: readonly string[]): string[] {
  return segments.map((segment) => (segment.startsWith(':') ? ':' : segment))
}

function shapeMatches(shape: readonly string[], actual: readonly string[]): boolean {
  if (shape.length !== actual.length) return false
  for (const [index, segment] of shape.entries()) {
    if (segment !== ':' && segment !== actual[index]) return false
  }
  return true
}

function extractParams(
  pattern: readonly string[],
  actual: readonly string[],
): Record<string, string> {
  const params: Record<string, string> = {}
  for (const [index, segment] of pattern.entries()) {
    if (!segment.startsWith(':')) continue
    const value = actual[index] ?? ''
    try {
      params[segment.slice(1)] = decodeURIComponent(value)
    } catch {
      throw new AuthwardError('BAD_REQUEST')
    }
  }
  return params
}

/**
 * Builds a router from endpoints. Static segments match exactly and `:name` segments
 * capture a parameter. Server-only endpoints are never routed.
 * @throws AuthwardError INVALID_OPTIONS when two endpoints share a method and route shape
 */
export function createRouter(
  endpoints: EndpointRecord,
): (method: string, path: string) => RouteMatch {
  const routes = new Map<string, Route>()
  for (const [name, endpoint] of Object.entries(endpoints)) {
    if (endpoint.config.serverOnly) continue
    const segments = splitPattern(endpoint.path)
    const shape = shapeOf(segments)
    const key = `/${shape.join('/')}`
    const route = routes.get(key) ?? { shape, methods: new Map() }
    if (route.methods.has(endpoint.config.method)) {
      throw new AuthwardError('INVALID_OPTIONS', {
        message: `Two endpoints use ${endpoint.config.method} ${endpoint.path}, including "${name}".`,
      })
    }
    route.methods.set(endpoint.config.method, { endpoint, segments })
    routes.set(key, route)
  }
  // Static routes win over parameter routes: try exact paths first.
  const ordered = [...routes.values()].sort(
    (a, b) => a.shape.filter((s) => s === ':').length - b.shape.filter((s) => s === ':').length,
  )

  return (method, path) => {
    const actual = splitRequestPath(path)
    if (!actual) return { kind: 'not-found' }
    for (const route of ordered) {
      if (!shapeMatches(route.shape, actual)) continue
      const target = route.methods.get(method.toUpperCase() as HttpMethod)
      if (target) {
        return {
          kind: 'found',
          endpoint: target.endpoint,
          params: extractParams(target.segments, actual),
        }
      }
      const cors = [...route.methods].filter(([, { endpoint }]) => endpoint.config.cors)
      return {
        kind: 'method-not-allowed',
        allowed: [...route.methods.keys()],
        cors: cors.map(([name]) => name),
      }
    }
    return { kind: 'not-found' }
  }
}
