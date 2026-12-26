import { z } from 'zod'
import { AuthwardError } from '../../src/domain/errors'
import { createEndpoint } from '../../src/http/endpoint'
import type { AuthPlugin } from '../../src/plugins/types'

/** Endpoints a test plugin adds, to prove plugins and typing work end to end. */
export const testEndpoints = {
  greet: createEndpoint(
    '/test/greet',
    { method: 'POST', body: z.object({ name: z.string().min(1) }) },
    (ctx) => ({ greeting: `Hello ${ctx.body.name}` }),
  ),
  item: createEndpoint(
    '/test/items/:id',
    { method: 'GET', query: z.object({ full: z.string().optional() }) },
    (ctx) => ({
      id: ctx.params.id ?? '',
      full: ctx.query.full === 'yes',
    }),
  ),
  cookie: createEndpoint('/test/cookie', { method: 'GET' }, (ctx) => {
    ctx.setHeader('set-cookie', 'a=1; Path=/')
    ctx.setHeader('set-cookie', 'b=2; Path=/')
    ctx.setHeader('x-test', 'yes')
    return { set: true }
  }),
  away: createEndpoint('/test/away', { method: 'GET' }, (ctx) =>
    ctx.redirect('https://app.test/next', 303),
  ),
  forbidden: createEndpoint('/test/forbidden', { method: 'GET' }, () => {
    throw new AuthwardError('FORBIDDEN')
  }),
  broken: createEndpoint('/test/broken', { method: 'GET' }, () => {
    throw new Error('secret database detail')
  }),
  internal: createEndpoint('/test/internal', { method: 'GET', serverOnly: true }, () => ({
    internal: true,
  })),
}

/** A plugin that adds the test endpoints, a schema field and an init step. */
export function testPlugin(onInit?: () => void): AuthPlugin<typeof testEndpoints> {
  return {
    id: 'test',
    endpoints: testEndpoints,
    schema: { user: { fields: { nickname: { type: 'string', required: false } } } },
    init: () => onInit?.(),
  }
}
