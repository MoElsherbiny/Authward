import { AuthwardError, createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { auditLog } from '@authward/plugins'
import { drizzle } from 'drizzle-orm/libsql'

const url = process.env.DATABASE_URL
if (!url)
  throw new AuthwardError('INVALID_OPTIONS', {
    message: 'Set DATABASE_URL to your Turso database URL, or to file:local.db for a local file.',
  })
// A local file needs no token.
const authToken = process.env.DATABASE_AUTH_TOKEN
// The dev server loads this file again after each edit. One shared connection keeps old
// ones from piling up.
const open = () => drizzle({ connection: { url, ...(authToken ? { authToken } : {}) } })
const shared = globalThis as typeof globalThis & { authDb?: ReturnType<typeof open> }
shared.authDb ??= open()
const db = shared.authDb

/** Prints the link in your terminal. Set up a real email sender before you launch. */
async function printLink(email: { user: { email: string }; url: string }): Promise<void> {
  if (!['localhost', '127.0.0.1'].includes(new URL(email.url).hostname))
    throw new Error('Set up an email sender. Links are printed only on localhost.')
  console.info(`\nEmail to ${email.user.email}: ${email.url}\n`)
}

/**
 * Your Authward instance. The secret comes from AUTH_SECRET and the public URL from
 * AUTH_URL. Without AUTH_URL it works on localhost, on any port. Set it before you deploy.
 * Docs: https://authward.buildwithsherbo.com/docs
 */
export const auth = createAuth({
  database: drizzleAdapter(db, { provider: 'sqlite' }),
  // A field of your own. `npx @authward/cli generate` adds it to the schema.
  user: { additionalFields: { company: { type: 'string', required: false } } },
  emailAndPassword: {
    enabled: true,
    sendResetPassword: printLink,
  },
  emailVerification: { sendVerificationEmail: printLink },
  plugins: [auditLog()],
})
