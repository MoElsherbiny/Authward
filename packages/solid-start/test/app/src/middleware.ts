import { createMiddleware } from '@solidjs/start/middleware'
import { authMiddleware } from '../../../src'
import { auth } from './auth'

export default createMiddleware(authMiddleware(auth))
