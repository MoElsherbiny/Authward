import type { Auth, AuthOptions } from '@authward/core'
import { createMiddleware, createServerFn } from '@tanstack/react-start'
import { expectTypeOf, it } from 'vitest'
import { authContext } from './index'

declare const auth: Auth<AuthOptions>

it('types the user and session that server functions read from the context', () => {
  const middleware = createMiddleware().server(authContext(auth))
  createServerFn()
    .middleware([middleware])
    .handler(async ({ context }) => {
      expectTypeOf(context.user).toExtend<{ email: string } | null>()
      expectTypeOf(context.user).not.toBeAny()
      return context.session?.id
    })
})
