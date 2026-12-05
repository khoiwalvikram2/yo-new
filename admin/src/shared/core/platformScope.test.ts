import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { canSeeAllWhitelabels, isPlatformWide } from './platformScope'

describe('isPlatformWide', () => {
  test('a super admin in core mode sees all whitelabels at once', () => {
    assert.equal(isPlatformWide(['Super Admin'], 'core'), true)
    assert.equal(isPlatformWide(['super_admin'], 'core'), true)
  })

  test('a director in core mode gets its own whitelabel: the server reads all of them for a super admin only', () => {
    assert.equal(isPlatformWide(['Director Admin'], 'core'), false)
    assert.equal(isPlatformWide(['Director'], 'core'), false)
    assert.equal(canSeeAllWhitelabels(['Director Admin']), false)
  })

  test('whitelabel mode, or any other role, is one whitelabel', () => {
    assert.equal(isPlatformWide(['Super Admin'], 'whitelabel'), false)
    assert.equal(isPlatformWide(['Admin'], 'core'), false)
    assert.equal(isPlatformWide(null, 'core'), false)
  })
})
