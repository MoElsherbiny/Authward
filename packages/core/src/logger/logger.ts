import { redact, redactText } from './redact'

/** Log levels from most to least detailed. */
export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

/** Where log lines go. Receives data that is already redacted. */
export type LogSink = (level: LogLevel, message: string, data?: unknown) => void

/** Logger settings in the Authward options. */
export interface LoggerOptions {
  /** The lowest level written. Default `warn`. */
  readonly level?: LogLevel
  /** Turns logging off. */
  readonly disabled?: boolean
  /**
   * `json` writes one JSON object per line, for log collectors. Default `pretty`.
   * Ignored when `log` is set.
   */
  readonly format?: 'pretty' | 'json'
  /** A custom sink, for example pino or your own logger. */
  readonly log?: LogSink
}

/** The logger used inside Authward and passed to plugins. */
export interface Logger {
  debug(message: string, data?: unknown): void
  info(message: string, data?: unknown): void
  warn(message: string, data?: unknown): void
  error(message: string, data?: unknown): void
  /** A logger that adds these fields, such as `{ requestId }`, to every line. */
  child(fields: Readonly<Record<string, unknown>>): Logger
}

const ORDER: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

const consoleSink: LogSink = (level, message, data) => {
  const line = `[authward] ${message}`
  // biome-ignore lint/suspicious/noConsole: the default sink writes to the console by design.
  const write = console[level]
  if (data === undefined) write(line)
  else write(line, data)
}

/** Writes one JSON line per entry, with time, level and message first. */
export const jsonSink: LogSink = (level, message, data) => {
  const extra = data === undefined ? {} : isRecord(data) ? data : { data }
  const head = { time: new Date().toISOString(), level, msg: message }
  // Fields named time, level or msg in the data never replace the real ones.
  const entry = { ...head, ...extra, ...head }
  // biome-ignore lint/suspicious/noConsole: the JSON sink writes to the console by design.
  console[level](JSON.stringify(entry))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function merge(fields: Readonly<Record<string, unknown>>, data: unknown): unknown {
  if (Object.keys(fields).length === 0) return data
  if (data === undefined) return fields
  if (isRecord(data) && !(data instanceof Error)) return { ...fields, ...data }
  return { ...fields, data }
}

function build(options: LoggerOptions, fields: Readonly<Record<string, unknown>>): Logger {
  const min = ORDER[options.level ?? 'warn']
  const sink = options.log ?? (options.format === 'json' ? jsonSink : consoleSink)
  const emit = (level: LogLevel) => (message: string, data?: unknown) => {
    if (options.disabled || ORDER[level] < min) return
    const payload = merge(fields, data)
    if (payload === undefined) sink(level, redactText(message))
    else sink(level, redactText(message), redact(payload))
  }
  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
    child: (more) => build(options, { ...fields, ...more }),
  }
}

/**
 * Creates a logger that drops lines below the level and redacts every line: secret
 * fields are removed, emails are masked and tokens in text are cut out.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  return build(options, {})
}
