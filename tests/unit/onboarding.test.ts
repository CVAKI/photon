import { describe, expect, it } from 'vitest'
import { useUi } from '../../src/renderer/store/ui'

describe('first-run onboarding flag', () => {
  it('starts as not done and stays done once finished', () => {
    const s = useUi.getState()
    expect(s.onboarded).toBe(false)
    s.finishOnboarding()
    expect(useUi.getState().onboarded).toBe(true)
  })
})
