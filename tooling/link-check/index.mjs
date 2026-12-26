import { posix } from 'node:path'

const REPO = 'https://github.com/MoElsherbiny/Authward'
const LINK = /\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)/g
const LEGACY = /auth-guard\.buildwithsherbo\.com|auth-guard-site|Auth-Guard/gi
const DRAFT = /\b(?:Phase \d+|TODO|FIXME|WIP|TBD)\b/g

/** Blanks out fenced code blocks while keeping line breaks so line numbers stay right. */
const blankFences = (text) =>
  text.replace(/^( *)(`{3,}|~{3,})[\s\S]*?^\1\2/gm, (block) => block.replace(/[^\n]/g, ''))

/** Blanks out code, keeping the line breaks so that line numbers stay right. */
const withoutCode = (text) => blankFences(text).replace(/`[^`\n]*`/g, '')

const withoutBlocks = (text) => text.replace(/^( *)(`{3,}|~{3,})[\s\S]*?^\1\2/gm, '')

/** The anchor GitHub gives a heading. */
const anchorOf = (heading) =>
  heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, '$1$2')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')

/** Every anchor a link to this text can use: its headings, and `<a id>` tags. */
export function anchorsOf(text) {
  const anchors = new Set()
  const seen = new Map()
  for (const [, heading] of withoutBlocks(text).matchAll(/^#{1,6} +(.+?)(?: +#+)?\r?$/gm)) {
    const anchor = anchorOf(heading)
    const count = seen.get(anchor) ?? 0
    seen.set(anchor, count + 1)
    anchors.add(count === 0 ? anchor : `${anchor}-${count}`)
  }
  for (const [, id] of text.matchAll(/<a (?:id|name)="([^"]+)"/g)) anchors.add(id)
  return anchors
}

/** Where a link points: a path in this repository and an anchor, or null for other sites. */
function targetOf(link, file) {
  const own = link === REPO || link.startsWith(`${REPO}#`) ? link.slice(REPO.length) : null
  if (own !== null) return { path: 'README.md', anchor: own.slice(1) }
  const full = /^\/(?:blob|tree)\/main\/([^#]+)(?:#(.*))?$/.exec(
    link.startsWith(REPO) ? link.slice(REPO.length) : '',
  )
  if (full) return { path: full[1], anchor: full[2] ?? '' }
  if (/^[a-z][a-z+.-]*:/i.test(link)) return null
  const [path, anchor = ''] = link.split('#')
  return { path: path ? posix.join(posix.dirname(file), decodeURI(path)) : file, anchor }
}

/** The links of these Markdown files (path to text) that lead to no file or no heading. */
export function brokenLinks(files, exists) {
  const anchors = new Map()
  const hasAnchor = (path, anchor) => {
    if (!anchors.has(path)) anchors.set(path, anchorsOf(files.get(path)))
    return anchors.get(path).has(anchor)
  }
  const broken = []
  for (const [file, source] of files) {
    const text = withoutCode(source)
    for (const match of text.matchAll(LINK)) {
      const target = targetOf(match[1], file)
      if (!target) continue
      const path = target.path.replace(/\/$/, '')
      const found = !path.startsWith('..') && exists(path)
      if (found && !(target.anchor && files.has(path) && !hasAnchor(path, target.anchor))) continue
      const line = text.slice(0, match.index).split('\n').length
      const reason = found ? 'no such heading' : 'no such file'
      broken.push({ file, line, link: match[1], reason })
    }
  }
  return broken
}

function isPublicDoc(file) {
  if (file === 'CHANGELOG.md' || file.endsWith('/CHANGELOG.md')) return false
  return (
    file === 'README.md' ||
    file.startsWith('docs/') ||
    /^packages\/[^/]+\/README\.md$/.test(file) ||
    /^examples\/(?:.*\/)?README\.md$/.test(file)
  )
}

function collectMatches(file, text, pattern, reason) {
  const hits = []
  for (const match of text.matchAll(pattern)) {
    const line = text.slice(0, match.index).split('\n').length
    hits.push({ file, line, match: match[0], reason })
  }
  return hits
}

/** Legacy brand leaks and draft planning markers in public documentation files. */
export function hygieneProblems(files) {
  const problems = []
  for (const [file, source] of files) {
    if (!isPublicDoc(file)) continue
    problems.push(...collectMatches(file, source, LEGACY, 'legacy Auth-Guard reference'))
    problems.push(...collectMatches(file, blankFences(source), DRAFT, 'draft planning marker'))
  }
  return problems
}

function resolveDocTarget(files, link, file) {
  const target = targetOf(link, file)
  if (!target) return null
  const path = target.path.replace(/\/$/, '')
  if (files.has(path)) return path
  const readme = `${path}/README.md`
  return files.has(readme) ? readme : null
}

/** `docs/**\/*.md` files that are not reachable via inbound links from `docs/README.md`. */
export function orphanDocs(files) {
  if (!files.has('docs/README.md')) return []
  const visited = new Set(['docs/README.md'])
  const queue = ['docs/README.md']
  while (queue.length > 0) {
    const current = queue.shift()
    const source = files.get(current)
    if (!source) continue
    for (const match of withoutCode(source).matchAll(LINK)) {
      const next = resolveDocTarget(files, match[1], current)
      if (next?.startsWith('docs/') && !visited.has(next)) {
        visited.add(next)
        queue.push(next)
      }
    }
  }
  return [...files.keys()]
    .filter((path) => path.startsWith('docs/') && path.endsWith('.md') && !visited.has(path))
    .sort()
}
