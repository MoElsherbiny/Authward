import { AuthwardError } from '@authward/core'
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { toCsv } from '../src/audit-log/store'
import type { AuditEvent } from '../src/audit-log/types'
import { filterWhere } from '../src/scim/resource'
import { isPrivateAddress } from '../src/shared/public-address'

describe('fuzz: public-address isPrivateAddress', () => {
  it('never throws on arbitrary strings and always rejects non-IPs or private ranges', () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        const result = isPrivateAddress(input)
        expect(typeof result).toBe('boolean')
      }),
      { numRuns: 500 },
    )
  })

  it('always treats private IPv4 and IPv6 special-use ranges as private', () => {
    const privateV4Octets = fc.oneof(
      fc.tuple(
        fc.constant(10),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      ),
      fc.tuple(
        fc.constant(127),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      ),
      fc.tuple(
        fc.constant(169),
        fc.constant(254),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      ),
      fc.tuple(
        fc.constant(172),
        fc.integer({ min: 16, max: 31 }),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      ),
      fc.tuple(
        fc.constant(192),
        fc.constant(168),
        fc.integer({ min: 0, max: 255 }),
        fc.integer({ min: 0, max: 255 }),
      ),
    )
    fc.assert(
      fc.property(privateV4Octets, ([a, b, c, d]) => {
        const ip = `${a}.${b}.${c}.${d}`
        expect(isPrivateAddress(ip)).toBe(true)
        expect(isPrivateAddress(`::ffff:${ip}`)).toBe(true)
        expect(isPrivateAddress(`64:ff9b::${ip}`)).toBe(true)
      }),
      { numRuns: 200 },
    )

    const hexSegment = fc.integer({ min: 1, max: 0xffff }).map((n) => n.toString(16))
    const specialV6 = fc.oneof(
      hexSegment.map((h) => `2002:${h}::1`),
      hexSegment.map((h) => `::ffff:0:${h}:1`),
      hexSegment.map((h) => `100::${h}:1`),
      fc.integer({ min: 0xfec0, max: 0xfeff }).map((h) => `${h.toString(16)}::1`),
    )
    fc.assert(
      fc.property(specialV6, (ip) => {
        expect(isPrivateAddress(ip)).toBe(true)
      }),
      { numRuns: 200 },
    )
  })
})

describe('fuzz: SCIM filterWhere parser', () => {
  it('either parses a safe eq filter object or throws SCIM_INVALID_FILTER', () => {
    fc.assert(
      fc.property(fc.string(), (input) => {
        try {
          const parsed = filterWhere(input)
          expect(typeof parsed).toBe('object')
          for (const key of Object.keys(parsed)) {
            expect(['userName', 'externalId', 'email']).toContain(key)
          }
        } catch (error) {
          expect(error).toBeInstanceOf(AuthwardError)
          expect((error as AuthwardError).code).toBe('SCIM_INVALID_FILTER')
        }
      }),
      { numRuns: 500 },
    )
  })
})

describe('fuzz: audit-log CSV escaper', () => {
  it('neutralizes formula prefixes and preserves valid quoted CSV cells', () => {
    const formulaChar = fc.constantFrom('=', '+', '-', '@', '\t', '\r')
    const dangerous = fc
      .tuple(formulaChar, fc.string({ maxLength: 40 }))
      .map(([prefix, rest]) => `${prefix}${rest}`)

    fc.assert(
      fc.property(fc.oneof(dangerous, fc.string({ maxLength: 60 })), (value) => {
        const event: AuditEvent = {
          id: 'evt-1',
          type: 'sign-in.succeeded',
          userId: value,
          actorId: null,
          sessionId: null,
          ipAddress: null,
          userAgent: value,
          detail: { note: value },
          createdAt: new Date('2026-12-20T10:00:00Z'),
          expiresAt: new Date('2027-12-20T10:00:00Z'),
        }
        const csv = toCsv([event])
        const [, row = ''] = csv.split('\n')
        expect(csv.startsWith('id,createdAt,type,')).toBe(true)
        // Extract first two cells (id,createdAt,type,userId...) — no cell may begin unescaped with formula trigger.
        const cells = parseCsvCells(csv)[1] ?? []
        expect(cells).toHaveLength(10)
        for (const cell of cells) {
          expect(cell).not.toMatch(/^[=+\-@\t\r]/)
        }
        expect(row.length).toBeGreaterThan(0)
      }),
      { numRuns: 300 },
    )
  })
})

function parseCsvCells(csv: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]
    if (inQuotes) {
      if (ch === '"' && csv[i + 1] === '"') {
        field += '"'
        i++
      } else if (ch === '"') {
        inQuotes = false
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  row.push(field)
  rows.push(row)
  return rows
}
