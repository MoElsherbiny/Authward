import { type AuthOptions, createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

// A setup that grew since the last release: tests turn the new fields on.
const grown = process.env.AUTHWARD_CLI_TEST_GROWN === 'yes'
const schema = { user: sqliteTable('user', { id: text('id').primaryKey() }) }

export const auth = createAuth({
  secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
  database: drizzleAdapter({}, { provider: 'sqlite', ...(grown ? { schema } : {}) }),
  ...(grown
    ? {
        user: {
          additionalFields: {
            plan: { type: 'string', defaultValue: "it's free" },
            company: { type: 'string', unique: true },
          },
        },
      }
    : {}),
} satisfies AuthOptions)
