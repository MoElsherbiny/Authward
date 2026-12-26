/** How strong a password looks, from 0 (very weak) to 4 (strong). */
export type StrengthScore = 0 | 1 | 2 | 3 | 4

/** A quick estimate for a meter. It guides people; the server still decides. */
export interface Strength {
  readonly score: StrengthScore
  /** A message key, such as `strength.weak`. */
  readonly label: string
}

const COMMON = [
  'password',
  'passw0rd',
  'qwerty',
  'letmein',
  'welcome',
  'admin',
  'iloveyou',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'master',
  'login',
  'abc123',
  '123456',
  '111111',
  'sunshine',
  'princess',
]

const LENGTH_STEPS = [8, 12, 16, 20]

const LABELS = [
  'strength.veryWeak',
  'strength.weak',
  'strength.fair',
  'strength.good',
  'strength.strong',
] as const

function classCount(password: string): number {
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/]
  return classes.filter((pattern) => pattern.test(password)).length
}

/** Counts runs of 4 or more repeated or consecutive characters, such as `aaaa` or `1234`. */
function patternRuns(password: string): number {
  let runs = 0
  let length = 1
  for (let i = 1; i < password.length; i++) {
    const step = password.charCodeAt(i) - password.charCodeAt(i - 1)
    length = Math.abs(step) <= 1 ? length + 1 : 1
    if (length === 4) runs++
  }
  return runs
}

/** The password without common passwords and hint words, which add no strength. */
function withoutKnownWords(lower: string, hints: readonly string[]): string {
  const words = [...COMMON, ...hints.filter((hint) => hint.length >= 3)]
  return words.reduce((text, word) => text.replaceAll(word, ''), lower)
}

/**
 * Scores a password from 0 (very weak) to 4 (strong). Matches the server's
 * `scorePassword` heuristic: length, character variety, repeats and sequences, common
 * passwords and personal words such as the user's name or email.
 * @param hints words the password should not lean on, such as the email's local part
 */
export function passwordStrength(value: string, hints: readonly string[] = []): Strength {
  const lower = value.toLowerCase()
  const cleanHints = hints.map((hint) => hint.toLowerCase().trim())
  const rest = withoutKnownWords(lower, cleanHints)
  if (rest.length < 4 || new Set(lower).size <= 3) {
    return { score: 0, label: LABELS[0] }
  }
  const lengthPoints = LENGTH_STEPS.filter((step) => rest.length >= step).length
  const varietyPoint = classCount(value) >= 3 ? 1 : 0
  const score = Math.max(
    0,
    Math.min(4, lengthPoints + varietyPoint - patternRuns(value)),
  ) as StrengthScore
  return { score, label: LABELS[score] }
}
