// Finds the TypeScript samples in Markdown: every fenced `ts` or `tsx` block, with its line
// number and whether the author marked it as a fragment that can't compile on its own.

const OPEN = /^([ \t]*)(`{3,})(ts|tsx|typescript)[ \t]*$/
const MARKER = /^\s*<!--\s*sample:\s*fragment\b\s*(?:\((.*)\))?\s*-->\s*$/

/** The nearest line above `index` that isn't blank. */
function lineAbove(lines, index) {
  for (let i = index - 1; i >= 0; i--) if (lines[i].trim()) return lines[i]
  return ''
}

/**
 * Every `ts` and `tsx` block of a Markdown file.
 * @param {string} file
 * @param {string} text
 * @returns {{ file: string, line: number, tsx: boolean, code: string, fragment: boolean, reason: string }[]}
 */
export function sampleBlocks(file, text) {
  const lines = text.split(/\r?\n/)
  const blocks = []
  for (let i = 0; i < lines.length; i++) {
    const open = OPEN.exec(lines[i])
    if (!open) continue
    const [, indent, fence, lang] = open
    const marker = MARKER.exec(lineAbove(lines, i))
    const line = i + 2
    const code = []
    for (i++; i < lines.length && lines[i].trim() !== fence; i++) {
      code.push(lines[i].startsWith(indent) ? lines[i].slice(indent.length) : lines[i])
    }
    blocks.push({
      file,
      line,
      tsx: lang === 'tsx',
      code: code.join('\n'),
      fragment: marker !== null,
      reason: marker?.[1]?.trim() ?? '',
    })
  }
  return blocks
}

/**
 * The blocks of many files, each text once: the agent skills repeat the READMEs and API pages.
 * @param {{ file: string, text: string }[]} files
 */
export function uniqueBlocks(files) {
  const seen = new Set()
  const ordered = [...files].sort((a, b) => Number(isSkill(a.file)) - Number(isSkill(b.file)))
  return ordered
    .flatMap(({ file, text }) => sampleBlocks(file.replaceAll('\\', '/'), text))
    .filter((block) => {
      if (isSkill(block.file) && seen.has(block.code)) return false
      seen.add(block.code)
      return true
    })
}

function isSkill(file) {
  return /^packages[\\/][^\\/]+[\\/]skill[\\/]/.test(file)
}
