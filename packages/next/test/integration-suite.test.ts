import { runIntegrationSuite } from '@authward/test-utils'
import { toNextJsHandler } from '../src'
import { makeServer } from './server'

runIntegrationSuite({
  name: 'next',
  make: () => {
    const { GET, POST } = toNextJsHandler(makeServer())
    return { fetch: (request) => (request.method === 'GET' ? GET(request) : POST(request)) }
  },
})
