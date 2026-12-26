import { expect, it } from 'vitest'
import type { Adapter } from '../storage/adapter'
import { tracedAdapter } from './traced-adapter'
import type { TelemetryTracer } from './types'

const spans: string[] = []
const span = { end: () => undefined, setStatus: () => undefined }
const tracer = {
  startSpan: (name: string) => {
    spans.push(name)
    return span
  },
} as unknown as TelemetryTracer

// Without it, counters fall back to reading and writing in turn, which is slower under load.
it("keeps the database's own counter when there is one", async () => {
  // Arrange
  const adapter = { id: 'sql', increment: async () => 3 } as unknown as Adapter
  const plain = { id: 'plain' } as unknown as Adapter

  // Act
  const count = await tracedAdapter(adapter, tracer).increment?.({
    model: 'apiKey',
    where: [],
    field: 'requestCount',
    amount: 1,
  })

  // Assert
  expect(count).toBe(3)
  expect(spans).toEqual(['authward db.increment apiKey'])
  expect(tracedAdapter(plain, tracer).increment).toBeUndefined()
})
