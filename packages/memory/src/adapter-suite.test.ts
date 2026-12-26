import { runAdapterSuite } from '@authward/test-utils'
import { memoryAdapter } from './memory-adapter'

runAdapterSuite({ name: 'memory', make: () => memoryAdapter() })
runAdapterSuite({ name: 'memory with database ids', ids: 'serial', make: () => memoryAdapter() })
