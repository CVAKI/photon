import { describe, it, expect } from 'vitest'
import { APP_NAME } from '@shared/types'

describe('branding', () => {
  it('uses the exact product name', () => {
    expect(APP_NAME).toBe('Phot(γ)n')
  })
})
