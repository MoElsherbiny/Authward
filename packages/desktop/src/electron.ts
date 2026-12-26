/**
 * Electron main-process helpers: a one-shot loopback listener for the browser's return, and
 * a token store encrypted with Electron's `safeStorage` (Keychain, DPAPI or the Linux secret
 * service).
 * @module
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { dirname } from 'node:path'
import type { TokenStore } from '@authward/expo'
import { type CallbackReceiver, onceWithTimeout, randomNonce } from './receiver'

export type { CallbackReceiver, PendingCallback } from './receiver'

/** Settings for {@link loopbackReceiver}. */
export interface LoopbackOptions {
  /** `127.0.0.1` (default) or `::1`. Never `localhost`, which a hosts file can redirect. */
  readonly host?: '127.0.0.1' | '::1'
  /** Seconds to wait for the browser. Default 300. */
  readonly timeout?: number
  /** The page the browser shows once it has handed the code over. Plain text. */
  readonly message?: string
}

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  connection: 'close',
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/**
 * Listens on a random loopback port for one sign-in (RFC 8252, section 7.3). The path holds
 * 128 random bits, only one GET is accepted, and the listener closes as soon as it has the
 * link or the time runs out. Needs `loopback: true` on the server's `expo()` plugin.
 */
export function loopbackReceiver(options: LoopbackOptions = {}): CallbackReceiver {
  const host = options.host ?? '127.0.0.1'
  const message = escapeHtml(options.message ?? 'You are signed in. You can close this tab.')
  return {
    start: () =>
      new Promise((resolve, reject) => {
        const path = `/auth/callback/${randomNonce()}`
        const done = onceWithTimeout(options.timeout ?? 300)
        let origin = ''
        const server = createServer((req: IncomingMessage, res: ServerResponse) => {
          // Compared as text first: a path such as `//` can't be parsed as an address, and an
          // exception here would take down the app's main process. The Host check turns away
          // DNS-rebinding pages that reach the port under another name.
          const target = req.url ?? ''
          const mark = target.indexOf('?')
          const search = mark < 0 ? '' : target.slice(mark)
          if (
            req.method !== 'GET' ||
            `http://${req.headers.host}` !== origin ||
            (mark < 0 ? target : target.slice(0, mark)) !== path
          ) {
            res.writeHead(404, { 'content-type': 'text/plain', connection: 'close' }).end()
            return
          }
          res
            .writeHead(200, PAGE_HEADERS)
            .end(`<!doctype html><title>Signed in</title><p>${message}</p>`)
          done.settle(`${origin}${path}${search}`)
        })
        const close = (): void => {
          done.settle(null)
          server.close()
          server.closeAllConnections()
        }
        void done.promise.then(() => setImmediate(close))
        const onStartError = (error: Error): void => reject(error)
        server.once('error', onStartError)
        server.listen(0, host, () => {
          server.off('error', onStartError)
          server.on('error', () => close())
          const address = server.address()
          const port = typeof address === 'object' && address ? address.port : 0
          origin = `http://${host === '::1' ? '[::1]' : host}:${port}`
          resolve({ callbackURL: `${origin}${path}`, wait: () => done.promise, close })
        })
      }),
  }
}

/** The parts of Electron's `safeStorage` used here. */
export interface SafeStorageModule {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
  getSelectedStorageBackend?(): string
}

/** Settings for {@link safeStorageTokens}. */
export interface SafeStorageTokenOptions {
  /** The file for the encrypted token, such as `join(app.getPath('userData'), 'session')`. */
  readonly file: string
}

const refused = (): Error =>
  new Error(
    '@authward/desktop: no OS keychain is available, so the session token is not saved. ' +
      'On Linux, install a secret service such as GNOME Keyring or KWallet.',
  )

/**
 * Keeps the token encrypted with `safeStorage`, in a file only this user can read. It refuses
 * to save when Electron has no real keychain (Linux's `basic_text` fallback), rather than
 * writing a token anyone with the file could use.
 */
export function safeStorageTokens(
  safeStorage: SafeStorageModule,
  options: SafeStorageTokenOptions,
): TokenStore {
  const stateFile = `${options.file}.state`
  let cache: string | null | undefined
  const usable = (): boolean =>
    safeStorage.isEncryptionAvailable() &&
    safeStorage.getSelectedStorageBackend?.() !== 'basic_text'
  const readEncrypted = async (target: string): Promise<string | null> => {
    const data = await readFile(target).catch(() => null)
    try {
      return data && usable() ? safeStorage.decryptString(data) : null
    } catch {
      await rm(target, { force: true })
      return null
    }
  }
  const writeEncrypted = async (target: string, plainText: string): Promise<void> => {
    if (!usable()) throw refused()
    await mkdir(dirname(target), { recursive: true })
    const temp = `${target}.${randomNonce()}.tmp`
    try {
      await writeFile(temp, safeStorage.encryptString(plainText), { mode: 0o600 })
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
  }
  return {
    check() {
      if (!usable()) throw refused()
    },
    async get() {
      if (cache !== undefined) return cache
      cache = await readEncrypted(options.file)
      return cache
    },
    async set(token) {
      await writeEncrypted(options.file, token)
      cache = token
    },
    async clear() {
      cache = null
      await rm(options.file, { force: true })
    },
    getState: () => readEncrypted(stateFile),
    async setState(state) {
      if (state === null) {
        await rm(stateFile, { force: true })
        return
      }
      await writeEncrypted(stateFile, state)
    },
  }
}
