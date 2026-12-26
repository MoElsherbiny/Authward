import { createAuthClient } from '@authward/client/react'
import type { auth } from './auth'

// A type-only import: no server code reaches the browser.
export const authClient = createAuthClient<typeof auth>()
