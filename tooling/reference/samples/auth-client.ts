// The `authClient` a sample means when it doesn't create one, typed from `./auth`.
import { createAuthClient } from '@authward/client/react'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>()
