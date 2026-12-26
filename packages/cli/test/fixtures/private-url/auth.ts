import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  secret: 'Zq8vN3rT6yB1kW4mP7xC0hJ5dF2sL9gAeU3oI6tR8nV',
  baseURL: process.env.PRIVATE_URL,
  database: memoryAdapter(),
})
