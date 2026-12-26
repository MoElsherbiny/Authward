import { describe, expect, it } from 'vitest'
import { en } from '../src'

const sources = import.meta.glob('../src/**/*.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
})

describe('message keys', () => {
  it('uses only keys that have wording', () => {
    // Arrange
    const known = new Set(Object.keys(en))
    const code = Object.entries(sources).filter(([path]) => !path.includes('/strings/'))
    // Act
    const used = code.flatMap(([, text]) =>
      [...text.matchAll(/'((?:errors|fields|notices|labels|strength)\.[A-Za-z]+)'/g)].map(
        (m) => m[1],
      ),
    )
    // Assert
    expect(used.length).toBeGreaterThan(50)
    expect(used.filter((key) => !known.has(key ?? ''))).toEqual([])
  })
})
