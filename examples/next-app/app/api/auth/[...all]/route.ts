import { toNextJsHandler } from '@authward/next'
import { auth } from '../../../../lib/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)
