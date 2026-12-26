import { type AuthOptions, createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { auditLog } from '@authward/plugins'
import { drizzle } from 'drizzle-orm/d1'

/** The bindings and secrets the Worker reads. */
export interface AuthEnv {
  /** Add it with `npx wrangler secret put AUTH_SECRET`, and to .dev.vars for local runs. */
  readonly AUTH_SECRET: string
  /** The public URL of your app. Without it, only localhost works for emailed links. */
  readonly AUTH_URL?: string
  /** Your D1 database, bound as DB in wrangler.jsonc. */
  readonly DB: Parameters<typeof drizzle>[0]
}

/** Prints the link in your terminal. Set up a real email sender before you launch. */
async function printLink(email: { user: { email: string }; url: string }): Promise<void> {
  if (!['localhost', '127.0.0.1'].includes(new URL(email.url).hostname))
    throw new Error('Set up an email sender. Links are printed only on localhost.')
  console.info(`\nEmail to ${email.user.email}: ${email.url}\n`)
}

/**
 * The options every request shares. `npx @authward/cli generate` reads your tables from
 * them, without a database.
 * Docs: https://authward.buildwithsherbo.com/docs
 */
export const authOptions = {
  // A field of your own. `npx @authward/cli generate` adds it to the schema.
  user: { additionalFields: { company: { type: 'string', required: false } } },
  emailAndPassword: {
    enabled: true,
    sendResetPassword: printLink,
  },
  emailVerification: { sendVerificationEmail: printLink },
  plugins: [auditLog()],
  // Counted in the database, so limits and account lockout hold across every instance.
  rateLimit: { storage: 'database' },
  // Your host sets this header to the visitor's IP. Rate limits count by it.
  advanced: { ipAddressHeaders: ['cf-connecting-ip'] },
} as const satisfies Partial<AuthOptions>

function build(env: AuthEnv) {
  return createAuth({
    ...authOptions,
    baseURL: env.AUTH_URL,
    secret: env.AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB), { provider: 'sqlite', transactions: false }),
  })
}

/** Your Authward instance, for typing the client. */
export type Auth = ReturnType<typeof build>

const cache = new WeakMap<AuthEnv, Auth>()

/** Returns the Authward instance for this Worker. Use it as `getAuth(c.env)` in Hono. */
export function getAuth(env: AuthEnv): Auth {
  const auth = cache.get(env) ?? build(env)
  cache.set(env, auth)
  return auth
}
