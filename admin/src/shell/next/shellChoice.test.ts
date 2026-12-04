import { test, describe, beforeEach } from 'vitest'
import assert from 'node:assert/strict'
import { SHELL_CHOICE_KEY, resolveShellChoice } from './shellChoice'

describe('resolveShellChoice', () => {
  beforeEach(() => localStorage.clear())

  test('the new shell is the default', () => {
    assert.equal(resolveShellChoice('', localStorage), 'next')
  })

  test('?shell=classic picks the old shell and keeps it for the next visits', () => {
    assert.equal(resolveShellChoice('?shell=classic', localStorage), 'classic')
    assert.equal(localStorage.getItem(SHELL_CHOICE_KEY), 'classic')
    assert.equal(resolveShellChoice('', localStorage), 'classic')
    assert.equal(resolveShellChoice('?tab=players', localStorage), 'classic')
  })

  test('?shell=next returns to the new shell', () => {
    resolveShellChoice('?shell=classic', localStorage)
    assert.equal(resolveShellChoice('?shell=next', localStorage), 'next')
    assert.equal(resolveShellChoice('', localStorage), 'next')
  })

  test('an unknown value or stored junk falls back to the new shell', () => {
    assert.equal(resolveShellChoice('?shell=fancy', localStorage), 'next')
    localStorage.setItem(SHELL_CHOICE_KEY, 'junk')
    assert.equal(resolveShellChoice('', localStorage), 'next')
  })

  test('works without storage (private mode that throws)', () => {
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    assert.equal(resolveShellChoice('?shell=classic', broken), 'classic')
    assert.equal(resolveShellChoice('', broken), 'next')
  })
})
