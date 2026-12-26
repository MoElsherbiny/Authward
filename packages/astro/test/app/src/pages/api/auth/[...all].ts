import type { APIRoute } from 'astro'
import { astroHandler } from '../../../../../../src'
import { auth } from '../../../auth'

export const prerender = false
export const ALL: APIRoute = astroHandler(auth)
