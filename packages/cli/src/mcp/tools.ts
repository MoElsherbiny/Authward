import type { DocSection, DocsIndex } from './docs-index'

const MAX_QUERY = 200
const MAX_RESULTS = 8
const SNIPPET = 320

/** What a tool call answers: text, and whether it failed. */
export interface ToolResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
  readonly isError?: boolean
}

function text(value: string, isError = false): ToolResult {
  return isError
    ? { content: [{ type: 'text', text: value }], isError }
    : { content: [{ type: 'text', text: value }] }
}

/** The tools, as `tools/list` describes them. All of them only read. */
export const TOOLS: readonly object[] = [
  {
    name: 'list_docs',
    title: 'List Authward docs',
    description:
      'Lists the Authward docs pages for the packages installed in this project, by id and title.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'search_docs',
    title: 'Search Authward docs',
    description:
      'Finds the docs sections that best match some words, such as "session cookie cache" or "organization invite". Returns page ids to read.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', minLength: 1, maxLength: MAX_QUERY } },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'read_doc',
    title: 'Read an Authward docs page',
    description:
      'Returns one docs page as Markdown, by the id that list_docs or search_docs gave. Pass a section heading to get only that section.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', maxLength: 100 },
        section: { type: 'string', maxLength: 200 },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

function words(query: string): string[] {
  const found = query.toLowerCase().match(/[a-z0-9][a-z0-9_.-]*/g) ?? []
  return [...new Set(found)].slice(0, 10)
}

function score(section: DocSection, terms: readonly string[]): number {
  const heading = section.heading.toLowerCase()
  const body = section.text.toLowerCase()
  let total = 0
  let matched = 0
  for (const term of terms) {
    if (!body.includes(term)) continue
    matched += 1
    total += body.split(term).length - 1 + (heading.includes(term) ? 5 : 0)
  }
  return matched === 0 ? 0 : total + matched * 50
}

function snippet(section: DocSection, terms: readonly string[]): string {
  const body = section.text.replace(/\s+/g, ' ')
  const lower = body.toLowerCase()
  const first = terms
    .map((term) => lower.indexOf(term))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0]
  const at = Math.max(0, (first ?? 0) - 80)
  return body.slice(at, at + SNIPPET).trim()
}

function search(index: DocsIndex, query: unknown): ToolResult {
  if (typeof query !== 'string' || query.length === 0 || query.length > MAX_QUERY)
    return text(`Pass a query of 1 to ${MAX_QUERY} characters.`, true)
  const terms = words(query)
  const ranked = index.sections
    .map((section) => ({ section, points: score(section, terms) }))
    .filter((hit) => hit.points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, MAX_RESULTS)
  if (ranked.length === 0) return text(`Nothing matched "${query}". Try other words, or list_docs.`)
  return text(
    ranked
      .map(({ section }) => `- ${section.page} › ${section.heading}\n  ${snippet(section, terms)}`)
      .join('\n'),
  )
}

function read(index: DocsIndex, id: unknown, heading: unknown): ToolResult {
  const page = typeof id === 'string' ? index.pages.find((p) => p.id === id) : undefined
  if (!page) return text('No page with that id. Call list_docs for the ids.', true)
  if (heading === undefined) return text(page.text)
  const wanted = typeof heading === 'string' ? heading.trim().toLowerCase() : ''
  const section = index.sections.find(
    (s) => s.page === page.id && s.heading.toLowerCase() === wanted,
  )
  return section ? text(section.text) : text(`No section "${String(heading)}" on ${page.id}.`, true)
}

/** Runs one tool. Unknown tools answer `undefined`, which the server turns into an error. */
export function callTool(
  index: DocsIndex,
  name: unknown,
  args: Record<string, unknown>,
): ToolResult | undefined {
  if (name === 'list_docs') {
    if (index.pages.length === 0)
      return text('No Authward docs found. Install your Authward packages, then try again.')
    return text(index.pages.map((page) => `- ${page.id}: ${page.title}`).join('\n'))
  }
  if (name === 'search_docs') return search(index, args.query)
  if (name === 'read_doc') return read(index, args.id, args.section)
  return undefined
}
