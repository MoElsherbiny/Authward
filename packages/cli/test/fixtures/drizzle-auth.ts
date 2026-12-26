import { createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'

// The adapter never touches the database while the CLI reads the schema.
export const auth = createAuth({
  secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
  database: drizzleAdapter({}, { provider: 'mysql' }),
  user: { additionalFields: { company: { type: 'string', required: false } } },
})
