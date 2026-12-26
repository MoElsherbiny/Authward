// Runs a command and copies what it prints to a file, so a test can open the link a starter
// "emails" to the terminal: node start-logged.mjs <file> <command>
import { spawn } from 'node:child_process'
import { createWriteStream, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const [file, command] = process.argv.slice(2)
mkdirSync(dirname(file), { recursive: true })
const log = createWriteStream(file)
const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
for (const stream of [child.stdout, child.stderr]) {
  stream.pipe(log, { end: false })
  stream.pipe(process.stdout, { end: false })
}
child.on('exit', (code) => process.exit(code ?? 1))
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
