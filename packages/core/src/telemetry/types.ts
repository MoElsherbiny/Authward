/** Span attribute values, as OpenTelemetry accepts them. */
export type AttributeValue = string | number | boolean

/** Span and metric attributes. */
export type Attributes = Readonly<Record<string, AttributeValue>>

/**
 * The part of an OpenTelemetry span Authward uses. A span from `@opentelemetry/api`
 * fits as it is, so there is no dependency to install.
 */
export interface TelemetrySpan {
  setAttribute(key: string, value: AttributeValue): unknown
  /** `code` 2 is an error, as in OpenTelemetry's `SpanStatusCode.ERROR`. */
  setStatus(status: { readonly code: number; readonly message?: string }): unknown
  end(): void
}

/** The part of an OpenTelemetry tracer Authward uses: `trace.getTracer('authward')`. */
export interface TelemetryTracer {
  startSpan(
    name: string,
    options?: { readonly kind?: number; readonly attributes?: Attributes },
  ): TelemetrySpan
}

/** A counter, as from OpenTelemetry's `meter.createCounter`. */
export interface TelemetryCounter {
  add(value: number, attributes?: Attributes): void
}

/** A histogram, as from OpenTelemetry's `meter.createHistogram`. */
export interface TelemetryHistogram {
  record(value: number, attributes?: Attributes): void
}

/** The part of an OpenTelemetry meter Authward uses: `metrics.getMeter('authward')`. */
export interface TelemetryMeter {
  createCounter(
    name: string,
    options?: { readonly description?: string; readonly unit?: string },
  ): TelemetryCounter
  createHistogram(
    name: string,
    options?: { readonly description?: string; readonly unit?: string },
  ): TelemetryHistogram
}

/**
 * Traces and metrics. Pass an OpenTelemetry tracer and meter. Spans and metrics carry
 * routes, methods, status codes and error codes, never user ids, emails or tokens.
 * @example
 * import { metrics, trace } from '@opentelemetry/api'
 * createAuth({ telemetry: { tracer: trace.getTracer('authward'), meter: metrics.getMeter('authward') } })
 */
export interface TelemetryOptions {
  /** An OpenTelemetry-style tracer for spans around each request and database call. */
  readonly tracer?: TelemetryTracer
  /** An OpenTelemetry-style meter for counters such as sign-ins and failures. */
  readonly meter?: TelemetryMeter
  /** Adds a span for every database call. Default `true` when a tracer is set. */
  readonly traceDatabase?: boolean
}
