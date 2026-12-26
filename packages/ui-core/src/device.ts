/** A browser and system name for a session's user agent, for lists like "Chrome on macOS". */
export interface DeviceInfo {
  readonly browser: string | null
  readonly os: string | null
  readonly mobile: boolean
}

const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Safari\//, 'Safari'],
]

const SYSTEMS: readonly (readonly [RegExp, string])[] = [
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
]

const first = (agent: string, table: readonly (readonly [RegExp, string])[]): string | null =>
  table.find(([pattern]) => pattern.test(agent))?.[1] ?? null

/**
 * Reads a user agent into names from a fixed list. It never returns text from the agent
 * itself, so a crafted user agent can't put its own words on the screen.
 */
export function describeDevice(userAgent: string | null | undefined): DeviceInfo {
  const agent = (userAgent ?? '').slice(0, 512)
  return {
    browser: first(agent, BROWSERS),
    os: first(agent, SYSTEMS),
    mobile: /Mobi|Android|iPhone|iPad/.test(agent),
  }
}
