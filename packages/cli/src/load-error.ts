import { isAuthwardError } from '@authward/core'

const SPECIFIER = /^Cannot find (?:module|package) '([^'\n]+)'/

function codeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : undefined
}

/** The module an import could not find, as written in the file or as a full path. */
export function missingModule(error: unknown): string | undefined {
  const code = codeOf(error)
  if (code !== 'MODULE_NOT_FOUND' && code !== 'ERR_MODULE_NOT_FOUND') return undefined
  return error instanceof Error ? SPECIFIER.exec(error.message)?.[1] : undefined
}

/** True when the error is Prisma's own "run prisma generate" one. */
export function needsPrismaClient(error: unknown): boolean {
  return error instanceof Error && error.message.includes('did not initialize yet')
}

/** Puts a variable's name where its value was, so a message never shows a secret. */
function redact(message: string): string {
  const named = Object.entries(process.env)
    .filter(([, value]) => value !== undefined && value.length >= 6)
    .sort(([, a], [, b]) => (b?.length ?? 0) - (a?.length ?? 0))
    .reduce((text, [name, value]) => text.replaceAll(value ?? '', `<${name}>`), message)
  return named.replace(/\/\/[^/@\s"']+@/g, '//***@')
}

function missingHelp(name: string): string {
  if (/^(\.|\/|[A-Za-z]:|file:)/.test(name))
    return `It imports "${name}", which doesn't exist. Check the path.`
  if (/^[@~$#]\//.test(name) || /^[$#]/.test(name))
    return `It imports "${name}", which looks like a path alias. Add it to \`paths\` in tsconfig.json.`
  const parts = name.split('/')
  const pkg = parts.slice(0, name.startsWith('@') ? 2 : 1).join('/')
  return `It imports "${name}", which isn't installed. Run \`npm install ${pkg}\`.`
}

/** The line and column of a syntax error. Never the source text, which can hold a secret. */
function syntaxPlace(error: Error): string | undefined {
  // jiti wraps its parser's error in a plain Error, with the real name in the message.
  if (error.name !== 'SyntaxError' && !error.message.startsWith('ParseError:')) return undefined
  const place = /:(\d+):(\d+)|\((\d+):(\d+)\)/.exec(`${error.message}\n${error.stack ?? ''}`)
  if (!place) return 'It has a syntax error.'
  return `It has a syntax error at line ${place[1] ?? place[3]}, column ${place[2] ?? place[4]}.`
}

/**
 * Explains why the auth file did not load. Authward's own messages are shown, since the
 * library writes them. Any other error may carry a connection string, so only its type is
 * named, and `--verbose` shows the rest.
 */
export function explainLoadError(path: string, error: unknown, verbose: boolean): string {
  const start = `Could not load the auth configuration in ${path}.`
  if (verbose)
    return `${start}\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  if (isAuthwardError(error) && codeOf(error) === 'INVALID_OPTIONS')
    return `${start} ${redact(error.message)}`
  const missing = missingModule(error)
  if (missing) return `${start} ${missingHelp(missing)}`
  const syntax = error instanceof Error ? syntaxPlace(error) : undefined
  if (syntax) return `${start} ${syntax}`
  const kind = error instanceof Error ? error.name : 'error'
  return `${start} It threw ${/^[AEIOU]/i.test(kind) ? 'an' : 'a'} ${kind}. Run the command again with --verbose to see it. The full text can contain secrets.`
}
