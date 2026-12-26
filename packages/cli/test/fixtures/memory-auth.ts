import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export default createAuth({
  secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
  database: memoryAdapter(),
  advanced: { generateId: 'serial' },
})
