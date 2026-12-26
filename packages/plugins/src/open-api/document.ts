import type { AnyEndpoint, EndpointRecord } from '@authward/core'
import { z } from 'zod'

type Json = Record<string, unknown>

/** An OpenAPI 3.1 document. */
export interface OpenApiDocument {
  readonly openapi: '3.1.0'
  readonly info: { readonly title: string; readonly version: string }
  readonly servers: readonly { readonly url: string }[]
  readonly paths: Readonly<Record<string, Json>>
  readonly components: Json
}

/** The JSON Schema of an input schema, or an open object for one that isn't made with Zod. */
function jsonSchema(schema: unknown): Json {
  if (!(schema instanceof z.ZodType)) return { type: 'object' }
  const { $schema: _dialect, ...json } = z.toJSONSchema(schema, {
    io: 'input',
    unrepresentable: 'any',
  }) as Json
  return json
}

const ERROR = { $ref: '#/components/responses/Error' }

function pathParameters(path: string): Json[] {
  return [...path.matchAll(/:(\w+)/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }))
}

function queryParameters(schema: unknown): Json[] {
  if (schema === undefined) return []
  const { properties = {}, required = [] } = jsonSchema(schema) as {
    properties?: Json
    required?: string[]
  }
  return Object.entries(properties).map(([name, value]) => ({
    name,
    in: 'query',
    required: required.includes(name),
    schema: value,
  }))
}

function operation(name: string, { path, config }: AnyEndpoint): Json {
  const parameters = [...pathParameters(path), ...queryParameters(config.query)]
  return {
    operationId: name,
    tags: [path.split('/')[1] ?? 'core'],
    ...(parameters.length > 0 ? { parameters } : {}),
    ...(config.body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: jsonSchema(config.body) } },
          },
        }
      : {}),
    responses: { 200: { description: 'The result, as JSON.' }, '4XX': ERROR, '5XX': ERROR },
  }
}

/** Describes every endpoint that answers over HTTP. Server-only ones are left out. */
export function openApiDocument(
  endpoints: EndpointRecord,
  about: { readonly title: string; readonly version: string; readonly url: string },
): OpenApiDocument {
  const paths: Record<string, Json> = {}
  for (const [name, endpoint] of Object.entries(endpoints)) {
    if (endpoint.config.serverOnly) continue
    const path = endpoint.path.replace(/:(\w+)/g, '{$1}')
    const methods = paths[path] ?? {}
    methods[endpoint.config.method.toLowerCase()] = operation(name, endpoint)
    paths[path] = methods
  }
  return {
    openapi: '3.1.0',
    info: { title: about.title, version: about.version },
    servers: [{ url: about.url }],
    paths,
    components: {
      responses: {
        Error: {
          description: 'What went wrong, as a stable code and a message.',
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['code', 'message'],
                properties: {
                  code: { type: 'string' },
                  message: { type: 'string' },
                  issues: { type: 'array', items: { type: 'object' } },
                },
              },
            },
          },
        },
      },
    },
  }
}
