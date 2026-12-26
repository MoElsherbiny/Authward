/** Reads one quoted cell starting after its opening quote; returns the text and the next index. */
function readQuoted(source: string, start: number): [string, number] {
  let value = ''
  let i = start
  while (i < source.length) {
    const char = source[i]
    if (char !== '"') value += char
    else if (source[i + 1] === '"') {
      value += '"'
      i++
    } else return [value, i + 1]
    i++
  }
  return [value, i]
}

/** Splits CSV into rows of cells. */
function cellsOf(source: string): string[][] {
  const rows: string[][] = [[]]
  let cell = ''
  let i = 0
  while (i < source.length) {
    const char = source[i]
    if (char === '"') {
      const [value, next] = readQuoted(source, i + 1)
      cell += value
      i = next
      continue
    }
    if (char === ',' || char === '\n' || char === '\r') {
      rows.at(-1)?.push(cell)
      cell = ''
      if (char !== ',') rows.push([])
      i += char === '\r' && source[i + 1] === '\n' ? 2 : 1
      continue
    }
    cell += char
    i++
  }
  rows.at(-1)?.push(cell)
  return rows
}

/**
 * Parses CSV with a header row into one object per row, following RFC 4180: quoted fields
 * may hold commas, doubled quotes and line breaks.
 */
export function parseCsv(source: string): Record<string, string>[] {
  const [header = [], ...body] = cellsOf(source).filter((row) => row.some((value) => value !== ''))
  return body.map((row) =>
    Object.fromEntries(header.map((name, index) => [name.trim(), row[index] ?? ''])),
  )
}
