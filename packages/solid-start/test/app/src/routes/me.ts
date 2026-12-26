import type { APIEvent } from '@solidjs/start/server'
import type { AuthLocals } from '../../../../src'
import type { auth } from '../auth'

export function GET({ locals }: APIEvent): Response {
  const { user } = locals as AuthLocals<typeof auth.options>
  return user ? Response.json({ email: user.email }) : new Response(null, { status: 401 })
}
