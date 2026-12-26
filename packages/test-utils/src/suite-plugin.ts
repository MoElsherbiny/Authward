import {
  type AuthPlugin,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type HttpMethod,
  type StandardSchemaV1,
} from '@authward/core'

/** What the suite's echo route answers. */
export interface SuiteEcho {
  readonly method: string
  readonly contentType: string | null
  readonly body: unknown
}

type Echo<M extends HttpMethod> = Endpoint<
  '/suite/echo',
  M,
  StandardSchemaV1<unknown>,
  undefined,
  SuiteEcho
>

/** The routes {@link suitePlugin} adds. */
export type SuiteEndpoints = {
  readonly suitePost: Echo<'POST'>
  readonly suitePut: Echo<'PUT'>
  readonly suitePatch: Echo<'PATCH'>
  readonly suiteDelete: Echo<'DELETE'>
}

const anything: StandardSchemaV1<unknown> = {
  '~standard': { version: 1, vendor: 'authward', validate: (value) => ({ value }) },
}

function echo<M extends HttpMethod>(method: M): Echo<M> {
  return createEndpoint(
    '/suite/echo',
    { method, body: anything },
    (ctx: EndpointContext): SuiteEcho => ({
      method: ctx.request?.method ?? '',
      contentType: ctx.headers.get('content-type'),
      body: ctx.body,
    }),
  )
}

/**
 * Add this to `plugins` in the app you pass to `runIntegrationSuite`. It answers with the method,
 * content type and body that reached Authward, so the suite can compare them. Tests only.
 */
export function suitePlugin(): AuthPlugin<SuiteEndpoints> {
  return {
    id: 'integration-suite',
    endpoints: {
      suitePost: echo('POST'),
      suitePut: echo('PUT'),
      suitePatch: echo('PATCH'),
      suiteDelete: echo('DELETE'),
    },
  }
}
