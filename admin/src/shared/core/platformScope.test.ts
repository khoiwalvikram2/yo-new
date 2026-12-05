import { describe, test } from 'vitest'
import assert from 'node:assert/strict'
import { isPlatformWide } from './platformScope'

describe('isPlatformWide', () => {
  test('a super admin or director in core mode sees all whitelabels at once', () => {
    assert.equal(isPlatformWide(['Super Admin'], 'core'), true)
    assert.equal(isPlatformWide(['Director Admin'], 'core'), true)
    assert.equal(isPlatformWide(['super_admin'], 'core'), true)
  })

  test('whitelabel mode, or any other role, is one whitelabel', () => {
    assert.equal(isPlatformWide(['Super Admin'], 'whitelabel'), false)
    assert.equal(isPlatformWide(['Admin'], 'core'), false)
    assert.equal(isPlatformWide(null, 'core'), false)
  })
})
