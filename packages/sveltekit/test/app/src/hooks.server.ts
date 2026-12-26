import type { Handle } from '@sveltejs/kit/hooks'
import { authHandle } from '../../../src'
import { auth } from './auth'

export const handle: Handle = authHandle(auth)
