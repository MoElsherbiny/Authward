import type { APIRoute } from 'astro'
import type { AuthLocals } from '../../../../src'
import type { auth } from '../auth'

export const prerender = false
export const GET: APIRoute = ({ locals }) => {
  const { user } = locals as AuthLocals<typeof auth.options>
  return user ? Response.json({ email: user.email }) : new Response(null, { status: 401 })
}
