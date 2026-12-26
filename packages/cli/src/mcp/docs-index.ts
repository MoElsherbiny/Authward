import { findPackage, readSkill } from '../init/skills'

const PACKAGE = /^@authward\/([a-z0-9][a-z0-9-]{0,40})$/

/** One page of docs: a package's SKILL.md or one of its reference files. */
export interface DocPage {
  /** A stable id such as `core` or `core/sessions`, used to read the page. */
  readonly id: string
  readonly title: string
  readonly text: string
}

/** One `##` section of a page, the unit that search returns. */
export interface DocSection {
  readonly page: string
  readonly heading: string
  readonly text: string
}

/** Every page and section the docs server can serve. */
export interface DocsIndex {
  readonly pages: readonly DocPage[]
  readonly sections: readonly DocSection[]
}

function titleOf(text: string, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(text.replace(/^---[\s\S]*?\r?\n---\r?\n/, ''))?.[1]
  return (heading ?? fallback).trim()
}

function sectionsOf(page: DocPage): DocSection[] {
  const parts = page.text.split(/^(?=##\s)/m)
  return parts.map((part) => ({
    page: page.id,
    heading: /^##\s+(.+)$/m.exec(part)?.[1]?.trim() ?? page.title,
    text: part,
  }))
}

/** Builds the index from pages already read, such as in a test. */
export function indexOf(pages: readonly DocPage[]): DocsIndex {
  const sorted = [...pages].sort((a, b) => (a.id < b.id ? -1 : 1))
  return { pages: sorted, sections: sorted.flatMap(sectionsOf) }
}

/**
 * Reads the docs that ship inside each installed Authward package, in its `skill` folder.
 * They match the installed version, and nothing is fetched from the network.
 */
export function loadDocs(cwd: string, packages: readonly string[]): DocsIndex {
  const pages: DocPage[] = []
  for (const name of [...new Set(packages)]) {
    const short = PACKAGE.exec(name)?.[1]
    const pkg = short ? findPackage(cwd, name) : undefined
    const files = short && pkg ? readSkill(pkg, `authward-${short}`) : undefined
    for (const file of files ?? []) {
      const page = file.path === 'SKILL.md' ? short : `${short}/${file.path.slice(11, -3)}`
      if (page) pages.push({ id: page, title: titleOf(file.text, page), text: file.text })
    }
  }
  return indexOf(pages)
}
