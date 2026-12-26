import axe from 'axe-core'

/**
 * Rules that need a real page or real layout. happy-dom draws nothing, so color contrast
 * is checked by the theme tests instead, and one screen is never a whole page.
 */
const PAGE_ONLY = ['color-contrast', 'region', 'landmark-one-main', 'page-has-heading-one']

/** Runs axe on one rendered screen and returns each violation as "rule: target". */
export async function violations(container: HTMLElement): Promise<string[]> {
  const result = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    rules: Object.fromEntries(PAGE_ONLY.map((id) => [id, { enabled: false }])),
    resultTypes: ['violations'],
  })
  return result.violations.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`),
  )
}
