import { createFileRoute } from '@tanstack/react-router'
import type { AuthContextValues } from '../../../../src'
import type { auth } from '../auth'

export const Route = createFileRoute('/me')({
  server: {
    handlers: {
      GET: ({ context }) => {
        const { user } = context as unknown as AuthContextValues<typeof auth.options>
        return user ? Response.json({ email: user.email }) : new Response(null, { status: 401 })
      },
    },
  },
})
