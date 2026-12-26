import type {
  Attributes,
  AttributeValue,
  TelemetryMeter,
  TelemetrySpan,
  TelemetryTracer,
} from '../src/telemetry/types'

/** One span a fake tracer saw. */
export interface RecordedSpan {
  readonly name: string
  readonly attributes: Record<string, AttributeValue>
  status?: number
  ended: boolean
}

/** A tracer that records every span, for tests. */
export function fakeTracer(): TelemetryTracer & { spans: RecordedSpan[] } {
  const spans: RecordedSpan[] = []
  return {
    spans,
    startSpan(name, options): TelemetrySpan {
      const span: RecordedSpan = { name, attributes: { ...options?.attributes }, ended: false }
      spans.push(span)
      return {
        setAttribute: (key, value) => {
          span.attributes[key] = value
        },
        setStatus: (status) => {
          span.status = status.code
        },
        end: () => {
          span.ended = true
        },
      }
    },
  }
}

/** One metric value a fake meter saw. */
export interface RecordedMetric {
  readonly name: string
  readonly value: number
  readonly attributes: Attributes | undefined
}

/** A meter that records every counter and histogram value, for tests. */
export function fakeMeter(): TelemetryMeter & { values: RecordedMetric[] } {
  const values: RecordedMetric[] = []
  const record = (name: string) => (value: number, attributes?: Attributes) =>
    void values.push({ name, value, attributes })
  return {
    values,
    createCounter: (name) => ({ add: record(name) }),
    createHistogram: (name) => ({ record: record(name) }),
  }
}
