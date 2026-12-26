import { createAuth } from '@authward/core'
import { prismaAdapter } from '@authward/prisma'
// @ts-expect-error: `prisma generate` writes this after the CLI has written the models
import { PrismaClient } from './generated/prisma/client.ts'

export const auth = createAuth({
  secret: 'Zq8vN3rT6yB1kW4mP7xC0hJ5dF2sL9gAeU3oI6tR8nV',
  database: prismaAdapter(new PrismaClient()),
})
