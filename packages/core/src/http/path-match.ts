/** True when a rule path covers the request path. `/a/*` covers `/a/b` but not `/a`. */
export function pathMatches(pattern: string, path: string): boolean {
  if (pattern.endsWith('/*')) return path.startsWith(pattern.slice(0, -1))
  return pattern === path
}
