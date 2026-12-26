import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({ secret: 'short', database: memoryAdapter() })
