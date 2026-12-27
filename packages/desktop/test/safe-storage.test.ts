import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { type SafeStorageModule, safeStorageTokens } from '../src/electron'

/** A stand-in keychain: reverses and tags the text so the file never holds the token. */
function keychain(backend = 'gnome_libsecret', available = true): SafeStorageModule {
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (text) => Buffer.from(`enc:${[...text].reverse().join('')}`),
    decryptString: (data) => {
      const text = data.toString()
      if (!text.startsWith('enc:')) throw new Error('bad data')
      return [...text.slice(4)].reverse().join('')
    },
  }
}

const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

async function tempFolder(): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'ag-desktop-'))
  folders.push(folder)
  return folder
}

const tempFile = async (): Promise<string> => join(await tempFolder(), 'session')

describe('safeStorageTokens', () => {
  it('saves the token encrypted, readable only by this user, and reads it back', async () => {
    // Arrange
    const file = await tempFile()
    const tokens = safeStorageTokens(keychain(), { file })

    // Act
    await tokens.set('tok-123')
    const fresh = await safeStorageTokens(keychain(), { file }).get()

    // Assert
    expect(fresh).toBe('tok-123')
    expect((await readFile(file)).toString()).not.toContain('tok-123')
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it.each([
    ['basic_text', true],
    ['gnome_libsecret', false],
  ])(
    'refuses to save when the backend is %s and encryption available is %s',
    async (backend, ok) => {
      // Arrange
      const tokens = safeStorageTokens(keychain(backend, ok), { file: await tempFile() })

      // Act
      const saving = tokens.set('tok-123')

      // Assert
      await expect(saving).rejects.toThrow(/no OS keychain/)
    },
  )

  it('treats a file it cannot decrypt as signed out and removes it', async () => {
    // Arrange
    const file = await tempFile()
    await writeFile(file, 'tampered')

    // Act
    const token = await safeStorageTokens(keychain(), { file }).get()

    // Assert
    expect(token).toBeNull()
    await expect(stat(file)).rejects.toThrow()
  })

  it('clears the file on sign-out', async () => {
    // Arrange
    const file = await tempFile()
    const tokens = safeStorageTokens(keychain(), { file })
    await tokens.set('tok-123')

    // Act
    await tokens.clear()

    // Assert
    expect(await tokens.get()).toBeNull()
    expect(await safeStorageTokens(keychain(), { file }).get()).toBeNull()
  })

  it('persists encrypted client state in file.state, clears it with null, and preserves it on token clear', async () => {
    const file = await tempFile()
    const stateFile = `${file}.state`
    const tokens = safeStorageTokens(keychain(), { file })

    await tokens.set('tok-123')
    await tokens.setState?.('{"trusted":"device-1"}')

    const fresh = safeStorageTokens(keychain(), { file })
    expect(await fresh.getState?.()).toBe('{"trusted":"device-1"}')
    expect((await readFile(stateFile)).toString()).not.toContain('device-1')
    if (process.platform !== 'win32') expect((await stat(stateFile)).mode & 0o777).toBe(0o600)

    // clear() removes session token only, keeping trusted-device state
    await tokens.clear()
    expect(await fresh.getState?.()).toBe('{"trusted":"device-1"}')

    // setState(null) removes state file
    await tokens.setState?.(null)
    expect(await fresh.getState?.()).toBeNull()
    await expect(stat(stateFile)).rejects.toThrow()
  })

  it('refuses setState when keychain is unavailable and removes tampered state files', async () => {
    const file = await tempFile()
    const unavailable = safeStorageTokens(keychain('basic_text', true), { file })
    await expect(unavailable.setState?.('state')).rejects.toThrow(/no OS keychain/)

    await writeFile(`${file}.state`, 'tampered')
    const tokens = safeStorageTokens(keychain(), { file })
    expect(await tokens.getState?.()).toBeNull()
    await expect(stat(`${file}.state`)).rejects.toThrow()
  })

  it('creates missing parent directories for set and setState', async () => {
    const file = join(await tempFolder(), 'deep', 'nested', 'session')
    const tokens = safeStorageTokens(keychain(), { file })

    await tokens.set('tok-nested')
    await tokens.setState?.('state-nested')

    const fresh = safeStorageTokens(keychain(), { file })
    expect(await fresh.get()).toBe('tok-nested')
    expect(await fresh.getState?.()).toBe('state-nested')
  })

  it('cleans up temporary files when rename fails during set or setState', async () => {
    const file = await tempFile()
    // Turn target paths into directories so rename(temp, target) fails on every OS
    await mkdir(file)
    await mkdir(`${file}.state`)
    const tokens = safeStorageTokens(keychain(), { file })

    await expect(tokens.set('tok-fail')).rejects.toThrow()
    await expect(tokens.setState?.('state-fail')).rejects.toThrow()

    const entries = await readdir(dirname(file))
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})
