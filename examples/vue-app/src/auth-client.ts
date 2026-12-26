import { createAuthClient } from '@authward/client/vue'
import type { auth } from './auth.ts'

// A type-only import: no server code reaches the browser.
export const authClient = createAuthClient<typeof auth>()
