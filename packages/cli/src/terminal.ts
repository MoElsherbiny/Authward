import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { confirm as clackConfirm, select as clackSelect, isCancel } from '@clack/prompts'
import type { Choice, CliIo, PackageManager } from './io'

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await prompt.question(`${question} (y/N) `)).trim())
  } finally {
    prompt.close()
  }
}

async function select<T extends string>(
  question: string,
  choices: readonly Choice<T>[],
  initial: T,
): Promise<T | undefined> {
  const options = choices.map((choice) =>
    choice.hint === undefined
      ? { value: choice.value, label: choice.label }
      : { value: choice.value, label: choice.label, hint: choice.hint },
  )
  const answer = await clackSelect<T>({
    message: question,
    options: options as Parameters<typeof clackSelect<T>>[0]['options'],
    initialValue: initial,
  })
  return isCancel(answer) ? undefined : answer
}

async function ask(question: string, initial: boolean): Promise<boolean | undefined> {
  const answer = await clackConfirm({ message: question, initialValue: initial })
  return isCancel(answer) ? undefined : answer
}

/**
 * Runs the package manager with fixed arguments: package names from the CLI's own lists,
 * never text from the person or the project. No shell runs, except on Windows, where the
 * managers are .cmd files that only start through one.
 */
function install(manager: PackageManager, args: readonly string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(manager, [...args], {
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    child.on('error', () => resolve(127))
    child.on('close', (code) => resolve(code ?? 1))
  })
}

/** The real terminal: prompts when a person is at it, plain output otherwise. */
export function terminalIo(): CliIo {
  return {
    cwd: process.cwd(),
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    confirm,
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    select,
    ask,
    install,
  }
}
