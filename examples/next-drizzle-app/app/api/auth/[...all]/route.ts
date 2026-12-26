import { toNextJsHandler } from '@authward/next'
import { auth } from '../../../../lib/auth'

// Every Authward route lives under /api/auth.
export const { GET, POST } = toNextJsHandler(auth)
