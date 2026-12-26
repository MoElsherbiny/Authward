// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/
const SAFE_HREF = /^(\/(?![/\\])|https?:\/\/|\?|#)/i

/**
 * Returns the address when it is safe to put in a link: a same-site path, an http(s) URL,
 * a query or a fragment. Anything else, such as `javascript:`, control characters or
 * `//evil.example`, gives `undefined` so the link is hidden.
 */
export function safeLinkHref(href: string | undefined): string | undefined {
  return href && !CONTROL_CHARS.test(href) && SAFE_HREF.test(href) ? href : undefined
}
