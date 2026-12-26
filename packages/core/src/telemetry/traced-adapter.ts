import type { Adapter } from '../storage/adapter'
import type { TelemetryTracer } from './types'

const CLIENT_KIND = 2
const ERROR_STATUS = 2
type Operation = Exclude<keyof Adapter, 'id' | 'setup' | 'transaction' | 'close'>
const OPERATIONS: readonly Operation[] = [
  'create',
  'findOne',
  'findMany',
  'update',
  'updateMany',
  'delete',
  'deleteMany',
  'count',
  'increment',
]

async function inSpan<R>(
  tracer: TelemetryTracer,
  adapter: Adapter,
  operation: string,
  model: string,
  run: () => Promise<R>,
): Promise<R> {
  const span = tracer.startSpan(`authward db.${operation} ${model}`, {
    kind: CLIENT_KIND,
    attributes: {
      'db.operation.name': operation,
      'db.collection.name': model,
      'authward.adapter': adapter.id,
    },
  })
  try {
    return await run()
  } catch (error) {
    span.setStatus({ code: ERROR_STATUS, message: error instanceof Error ? error.name : 'error' })
    throw error
  } finally {
    span.end()
  }
}

/**
 * Wraps an adapter so every call gets a span named after the operation and model.
 * Spans carry no values or conditions, so no personal data reaches the tracer.
 */
export function tracedAdapter(adapter: Adapter, tracer: TelemetryTracer): Adapter {
  const traced: Record<string, unknown> = { id: adapter.id }
  if (adapter.setup) traced.setup = adapter.setup.bind(adapter)
  if (adapter.close) traced.close = adapter.close.bind(adapter)
  for (const operation of OPERATIONS) {
    // `increment` is optional, and core counts another way when an adapter has none.
    if (!adapter[operation]) continue
    traced[operation] = (args: { model: string }) =>
      inSpan(tracer, adapter, operation, args.model, () =>
        // Looked up on each call, so the adapter's own method is always the one used.
        (adapter[operation] as (args: { model: string }) => Promise<unknown>).call(adapter, args),
      )
  }
  const transaction = adapter.transaction?.bind(adapter)
  if (transaction) {
    traced.transaction = <R>(run: (inner: Adapter) => Promise<R>) =>
      inSpan(tracer, adapter, 'transaction', '*', () =>
        transaction((inner) => run(tracedAdapter(inner, tracer))),
      )
  }
  return traced as unknown as Adapter
}
