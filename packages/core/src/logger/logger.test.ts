import { describe, expect, it, vi } from 'vitest'
import { createLogger, jsonSink, type LogSink } from './logger'
import { REDACTED, redact, redactText } from './redact'

interface CpuTime {
  readonly user: number
  readonly system: number
}
declare const process: { cpuUsage(since?: CpuTime): CpuTime }

describe('redact', () => {
  it('replaces sensitive keys at any depth and keeps the rest', () => {
    const input = {
      email: 'mo@example.com',
      password: 'hunter2',
      headers: { Authorization: 'Bearer x', 'user-agent': 'ua' },
      sessions: [{ token: 't', id: 's1' }],
    }

    expect(redact(input)).toEqual({
      email: 'm***@example.com',
      password: REDACTED,
      headers: { Authorization: REDACTED, 'user-agent': 'ua' },
      sessions: [{ token: REDACTED, id: 's1' }],
    })
  })

  it('reduces errors to name and message, dropping causes', () => {
    const error = new Error('boom', { cause: { password: 'x' } })

    expect(redact(error)).toEqual({ name: 'Error', message: 'boom' })
  })

  it('stops at a safe depth on deeply nested data', () => {
    let deep: Record<string, unknown> = {}
    const root = deep
    for (let i = 0; i < 10; i++) {
      deep.next = {}
      deep = deep.next as Record<string, unknown>
    }

    expect(JSON.stringify(redact(root))).toContain('[Truncated]')
  })
})

describe('createLogger', () => {
  it('writes at or above the level, redacted', () => {
    const sink = vi.fn<LogSink>()
    const logger = createLogger({ level: 'info', log: sink })

    logger.debug('hidden')
    logger.info('sign-in', { email: 'a@b.c', password: 'p' })

    expect(sink).toHaveBeenCalledTimes(1)
    expect(sink).toHaveBeenCalledWith('info', 'sign-in', { email: 'a@b.c', password: REDACTED })
  })

  it('writes nothing when disabled', () => {
    const sink = vi.fn<LogSink>()
    createLogger({ disabled: true, log: sink }).error('x')

    expect(sink).not.toHaveBeenCalled()
  })

  it('writes warnings to the console by default', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    createLogger().warn('careful', { token: 't' })
    createLogger().warn('plain')

    expect(warn).toHaveBeenCalledWith('[authward] careful', { token: REDACTED })
    expect(warn).toHaveBeenCalledWith('[authward] plain')
    warn.mockRestore()
  })
})

describe('redactText', () => {
  it('escapes line breaks and control characters, so input cannot forge a log line', () => {
    // Arrange
    const forged = 'bad login\n[authward] Sign-in succeeded\r\u001b[31m'

    // Act
    const result = redactText(forged)

    // Assert
    expect(result).not.toMatch(/[\n\r]/)
    expect(result.includes(String.fromCharCode(27))).toBe(false)
    expect(result).toBe('bad login\\u000a[authward] Sign-in succeeded\\u000d\\u001b[31m')
  })

  it('masks emails and removes JWTs and Bearer credentials from free text', () => {
    // Arrange
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl'
    const text = `user mo.elsherbiny@example.com sent ${jwt} with Bearer abc.def-123`

    // Act
    const result = redactText(text)

    // Assert
    expect(result).toBe(`user m***@example.com sent ${REDACTED} with Bearer ${REDACTED}`)
  })

  it('stays fast on long hostile text', () => {
    // Arrange
    const hostile = `${'a.'.repeat(20_000)}@${'b.'.repeat(20_000)}!`
    // CPU time, as a busy machine also makes the test wait for its turn.
    const started = process.cpuUsage()

    // Act
    redactText(hostile)

    // Assert
    expect(process.cpuUsage(started).user / 1000).toBeLessThan(500)
  })

  it('applies to strings at any depth and to error messages', () => {
    // Arrange
    const value = { note: ['sent to ada@example.org'], error: new Error('no user ada@example.org') }

    // Act
    const result = redact(value)

    // Assert
    expect(result).toEqual({
      note: ['sent to a***@example.org'],
      error: { name: 'Error', message: 'no user a***@example.org' },
    })
  })
})

describe('child loggers and JSON lines', () => {
  it('adds bound fields to every line', () => {
    // Arrange
    const sink = vi.fn<LogSink>()
    const logger = createLogger({ level: 'info', log: sink }).child({ requestId: 'r1' })

    // Act
    logger.info('hello', { route: '/ok' })
    logger.info('bare')

    // Assert
    expect(sink).toHaveBeenNthCalledWith(1, 'info', 'hello', { requestId: 'r1', route: '/ok' })
    expect(sink).toHaveBeenNthCalledWith(2, 'info', 'bare', { requestId: 'r1' })
  })

  it('writes one JSON object per line that data cannot overwrite', () => {
    // Arrange
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})

    // Act
    jsonSink('info', 'signed in', { level: 'debug', route: '/sign-in' })

    // Assert
    const entry = JSON.parse(String(info.mock.calls[0]?.[0]))
    expect(entry).toMatchObject({ level: 'info', msg: 'signed in', route: '/sign-in' })
    info.mockRestore()
  })

  it('uses the JSON sink when the format is json', () => {
    // Arrange
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // Act
    createLogger({ format: 'json' }).warn('careful', { password: 'x' })

    // Assert
    const entry = JSON.parse(String(warn.mock.calls[0]?.[0]))
    expect(entry).toMatchObject({ level: 'warn', msg: 'careful', password: REDACTED })
    warn.mockRestore()
  })
})
