import { createAuth } from '@authward/core'
import { auditLog } from '@authward/plugins'
import { prismaAdapter } from '@authward/prisma'
import { PrismaLibSql } from '@prisma/adapter-libsql'
import { PrismaClient } from './generated/prisma/client.ts'

const prisma = new PrismaClient({
  adapter: new PrismaLibSql({ url: process.env.DATABASE_URL ?? 'file:./prisma/dev.db' }),
})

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
  database: prismaAdapter(prisma),
  // A field of your own. `npx @authward/cli generate` adds it to the schema.
  user: { additionalFields: { company: { type: 'string', required: false } } },
  emailAndPassword: {
    enabled: true,
    sendResetPassword: printLink,
  },
  emailVerification: { sendVerificationEmail: printLink },
  plugins: [auditLog()],
})
