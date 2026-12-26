import { randomBytes } from 'node:crypto'
import { type Auth, createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { passkey } from '@authward/passkey'
import { twoFactor } from '@authward/plugins/two-factor'

function makeAuth() {
  return createAuth({
    // Set AUTH_SECRET in a real app. A random one means sessions end on restart.
    secret: process.env.AUTH_SECRET ?? randomBytes(32).toString('base64url'),
    baseURL: process.env.AUTH_URL ?? 'http://localhost:3000',
    // The memory adapter keeps this example free of setup. Use a real adapter in an app.
    database: memoryAdapter(),
    emailAndPassword: { enabled: true },
    plugins: [passkey({ rpName: 'Authward example' }), twoFactor({ issuer: 'Authward example' })],
  })
}

// Route handlers and pages can load this module separately. One shared instance keeps
// the in-memory data in one place. An app with a real database doesn't need this.
const shared = globalThis as typeof globalThis & { authward?: ReturnType<typeof makeAuth> }
shared.authward ??= makeAuth()
export const auth: ReturnType<typeof makeAuth> & Auth = shared.authward
