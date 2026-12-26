// @ts-expect-error: Next.js provides this module
import 'server-only'
import { memoryAdapter } from '@authward/memory'

export const store = memoryAdapter()
