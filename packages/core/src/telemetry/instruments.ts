import type { AuthEvent } from '../events/types'
import type {
  Attributes,
  TelemetryCounter,
  TelemetryHistogram,
  TelemetryOptions,
  TelemetrySpan,
} from './types'

const SERVER_KIND = 1
const ERROR_STATUS = 2

/** Ends one request's span and records its metrics. */
export type FinishRequest = (status: number, errorCode?: string) => void

/** Request spans, request metrics and sign-in metrics, or no-ops without telemetry. */
export interface Instruments {
  /** Starts timing one request. `route` is the endpoint path, such as `/sign-in/email`. */
  startRequest(method: string, route: string): FinishRequest
  /** Counts sign-in results from security events. */
  onEvent(event: AuthEvent): void
}

const SIGN_IN_RESULTS: Readonly<Record<string, string>> = {
  'sign-in.succeeded': 'succeeded',
  'sign-in.failed': 'failed',
  'sign-in.blocked': 'blocked',
  'sign-in.challenged': 'challenged',
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= 64 ? value : undefined
}

function signInAttributes(event: AuthEvent, result: string): Attributes {
  const attributes: Record<string, string> = { result }
  const method = text(event.detail?.method)
  const reason = text(event.detail?.reason)
  if (method) attributes.method = method
  if (reason) attributes.reason = reason
  return attributes
}

function endSpan(span: TelemetrySpan | undefined, status: number, errorCode?: string): void {
  if (!span) return
  span.setAttribute('http.response.status_code', status)
  if (errorCode) span.setAttribute('authward.error_code', errorCode)
  if (status >= 500) span.setStatus({ code: ERROR_STATUS, message: errorCode ?? 'error' })
  span.end()
}

interface Meters {
  readonly requests: TelemetryCounter
  readonly duration: TelemetryHistogram
  readonly signIns: TelemetryCounter
}

function createMeters(options: TelemetryOptions): Meters | undefined {
  const meter = options.meter
  if (!meter) return undefined
  return {
    requests: meter.createCounter('authward.requests', { description: 'Auth requests' }),
    duration: meter.createHistogram('authward.request.duration', {
      description: 'Time to answer an auth request',
      unit: 'ms',
    }),
    signIns: meter.createCounter('authward.sign_ins', {
      description: 'Sign-in attempts by result',
    }),
  }
}

/** Builds the instruments. With no tracer or meter, every call does nothing. */
export function createInstruments(options: TelemetryOptions = {}): Instruments {
  const meters = createMeters(options)
  const tracer = options.tracer
  return {
    startRequest(method, route) {
      const started = Date.now()
      const span = tracer?.startSpan(`authward ${method} ${route}`, {
        kind: SERVER_KIND,
        attributes: { 'http.request.method': method, 'http.route': route },
      })
      return (status, errorCode) => {
        endSpan(span, status, errorCode)
        if (!meters) return
        const attributes: Record<string, string | number> = { method, route, status }
        if (errorCode) attributes.error_code = errorCode
        meters.requests.add(1, attributes)
        meters.duration.record(Date.now() - started, attributes)
      }
    },
    onEvent(event) {
      const result = SIGN_IN_RESULTS[event.type]
      if (meters && result) meters.signIns.add(1, signInAttributes(event, result))
    },
  }
}
