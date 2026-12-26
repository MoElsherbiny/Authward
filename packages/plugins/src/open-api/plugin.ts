import {
  type AuthContext,
  type AuthPlugin,
  AuthwardError,
  authUrl,
  coreEndpoints,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type EndpointRecord,
} from '@authward/core'
import { type OpenApiDocument, openApiDocument } from './document'

/** Options for {@link openApi}. */
export interface OpenApiOptions {
  /** The version shown in the document. Default `1.0.0`. */
  readonly version?: string
  /**
   * Who may read the document, for example only your team. By default anyone can, which shows
   * the routes you turned on but never data or settings.
   */
  readonly allow?: (ctx: EndpointContext) => boolean | Promise<boolean>
}

/** The routes of {@link openApi}. */
export type OpenApiEndpoints = {
  readonly openApiDocument: Endpoint<'/openapi.json', 'GET', undefined, undefined, OpenApiDocument>
}

type CachedDocument = Omit<OpenApiDocument, 'servers'>

function allEndpoints(context: AuthContext): EndpointRecord {
  const endpoints: Record<string, EndpointRecord[string]> = { ...coreEndpoints }
  for (const plugin of context.resolved.plugins) Object.assign(endpoints, plugin.endpoints)
  return endpoints
}

/**
 * Serves an OpenAPI 3.1 document of every route you turned on at `GET /openapi.json`, for
 * clients in other languages. Inputs are described in full; answers only as JSON.
 * @example
 * openApi({ allow: async (ctx) => (await getCurrentSession(ctx))?.user.role === 'admin' })
 */
export function openApi(options: OpenApiOptions = {}): AuthPlugin<OpenApiEndpoints> {
  const cache = new WeakMap<AuthContext['resolved'], CachedDocument>()
  return {
    id: 'open-api',
    endpoints: {
      /** The OpenAPI 3.1 document of the routes this app turned on. */
      openApiDocument: createEndpoint(
        '/openapi.json',
        { method: 'GET' },
        async (ctx): Promise<OpenApiDocument> => {
          if (options.allow && !(await options.allow(ctx))) throw new AuthwardError('NOT_FOUND')
          let cached = cache.get(ctx.context.resolved)
          if (!cached) {
            const { servers: _servers, ...spec } = openApiDocument(allEndpoints(ctx.context), {
              title: ctx.context.appName,
              version: options.version ?? '1.0.0',
              url: '',
            })
            cached = spec
            cache.set(ctx.context.resolved, cached)
          }
          return { ...cached, servers: [{ url: authUrl(ctx, '') }] }
        },
      ),
    },
    rateLimit: [{ path: '/openapi.json', window: 60, max: 30 }],
  }
}
