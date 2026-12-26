import { createMiddleware, createStart } from '@tanstack/react-start'
import { authContext } from '../../../src'
import { auth } from './auth'

const session = createMiddleware().server(authContext(auth))

export const startInstance = createStart(() => ({ requestMiddleware: [session] }))
