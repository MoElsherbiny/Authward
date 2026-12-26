import type { MiddlewareHandler } from 'astro'
import { authMiddleware } from '../../../src'
import { auth } from './auth'

export const onRequest: MiddlewareHandler = authMiddleware(auth)
