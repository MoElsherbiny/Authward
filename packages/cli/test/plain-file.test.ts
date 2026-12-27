import { linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { writeSecret } from '../src/init/env-file'
import { readPlainFile } from '../src/plain-file'
import { initProject } from './init-helpers'

/** Windows lets only some accounts make links, so tests that need one skip where it can't. */
function tryLink(target: string, path: string): boolean {
  try {
    symlinkSync(target, path)
    return true
  } catch {
    return false
  }
}

describe('readPlainFile', () => {
  it('reads a normal file with its details', () => {
    const path = join(initProject(), 'a.txt')
    writeFileSync(path, 'héllo')
    const file = readPlainFile(path)
    expect(file).toMatchObject({ kind: 'file', text: 'héllo' })
    expect(file.kind === 'file' && file.stat.size).toBe(6)
  })

  it('tells a missing file from a folder and a file with a second name', () => {
    const root = initProject()
    mkdirSync(join(root, 'folder'))
    writeFileSync(join(root, 'one'), 'x')
    linkSync(join(root, 'one'), join(root, 'two'))
    expect(readPlainFile(join(root, 'none')).kind).toBe('missing')
    expect(readPlainFile(join(root, 'folder')).kind).toBe('unsafe')
    expect(readPlainFile(join(root, 'two')).kind).toBe('unsafe')
  })

  it('refuses a link, also one that points nowhere', ({ skip }) => {
    const root = initProject()
    writeFileSync(join(root, 'real'), 'x')
    if (!tryLink(join(root, 'real'), join(root, 'link'))) skip()
    tryLink(join(root, 'gone'), join(root, 'dangling'))
    expect(readPlainFile(join(root, 'link')).kind).toBe('unsafe')
    expect(readPlainFile(join(root, 'dangling')).kind).toBe('unsafe')
  })

  it('leaves a file over the limit unread', () => {
    const path = join(initProject(), 'big')
    writeFileSync(path, 'x'.repeat(11))
    expect(readPlainFile(path, 10).kind).toBe('unsafe')
    expect(readPlainFile(path, 11).kind).toBe('file')
  })
})

describe('writeSecret', () => {
  it('creates, extends and then keeps the env file', () => {
    const root = initProject({}, '.env\n')
    const path = join(root, '.env')
    expect(writeSecret(root, '.env', 'one').kind).toBe('written')
    expect(readFileSync(path, 'utf8')).toBe('AUTH_SECRET=one\n')
    writeFileSync(path, 'NAME=é')
    expect(writeSecret(root, '.env', 'two').kind).toBe('written')
    expect(readFileSync(path, 'utf8')).toBe('NAME=é\nAUTH_SECRET=two\n')
    expect(writeSecret(root, '.env', 'three').kind).toBe('present')
  })
})
