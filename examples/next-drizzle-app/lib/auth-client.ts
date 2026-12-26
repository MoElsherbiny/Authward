import { createAuthClient } from '@authward/client/react'
import type { auth } from './auth'

/** Calls your auth routes from the browser, with types from your server setup. */
export const authClient = createAuthClient<typeof auth>()
