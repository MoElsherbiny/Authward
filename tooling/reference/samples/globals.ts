// Names a sample may use without declaring them, with their real types.
import type { Adapter } from '@authward/core'
import type { AnyRoute } from '@tanstack/react-router'
import type { auth as authInstance } from './auth'
import type { authClient as client } from './auth-client'

declare global {
  const auth: typeof authInstance
  const authClient: typeof client
  const request: Request
  const email: string
  const password: string
  const code: string
  const userId: string
  /** Put into a sample's `createAuth({ ... })` when it leaves `database` out. */
  const sampleDatabase: Adapter
}

// TanStack Router writes this list from the app's route files.
declare module '@tanstack/react-router' {
  interface FileRoutesByPath {
    '/api/auth/$': {
      parentRoute: AnyRoute
      id: '/api/auth/$'
      path: '/api/auth/$'
      fullPath: '/api/auth/$'
    }
  }
}
