import { useEffect, useState } from 'react'
import { useUi } from '../store/ui'
import { useProviders } from '../store/providers'
import { useWorkspace } from '../store/workspace'

const STEPS = ['Welcome', 'Workspace', 'Model'] as const

/** First-run welcome (RW-1): workspace folder, then a model. Shown once; never for someone who already has a key. */
export function Onboarding(): React.JSX.Element | null {
  const { onboarded, finishOnboarding, setNav } = useUi()
  const { ready, keys } = useProviders()
  const { info, error, load, pick } = useWorkspace()
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (!onboarded) void load()
  }, [onboarded, load])
  useEffect(() => {
    // someone who set up keys before this screen existed does not need it
    if (!onboarded && ready && keys.length > 0) finishOnboarding()
  }, [onboarded, ready, keys.length, finishOnboarding])

  if (onboarded || !ready) return null

  const done = (to?: 'providers'): void => {
    finishOnboarding()
    if (to) setNav(to)
  }

  return (
    <div className="onb-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to Phot(γ)n">
      <div className="onb">
        <div className="onb-steps">
          {STEPS.map((s, i) => (
            <span key={s} className={i === step ? 'on' : i < step ? 'past' : ''}>
              {i + 1}. {s}
            </span>
          ))}
        </div>
        {step === 0 && (
          <>
            <h2>Welcome to Phot(γ)n</h2>
            <p>
              A terminal and an AI agent side by side. The agent can run commands and edit files in your
              workspace folder, and it asks before anything risky.
            </p>
            <p className="hint">The safety mode is on &quot;Ask for risky&quot;. You can change it in Settings.</p>
          </>
        )}
        {step === 1 && (
          <>
            <h2>Choose your workspace</h2>
            <p>The agent works inside this folder.</p>
            <p className="onb-path">{info?.root ?? 'Loading…'}</p>
            {info?.locked ? (
              <p className="hint">The folder is set by PHOTON_WORKSPACE.</p>
            ) : (
              <button type="button" className="btn" onClick={() => void pick()}>
                Choose another folder
              </button>
            )}
            {error && <p className="onb-error">{error}</p>}
          </>
        )}
        {step === 2 && (
          <>
            <h2>Add a model</h2>
            <p>
              Paste an API key in Providers (OpenRouter and Groq have free models), or use a local Ollama model
              with no key.
            </p>
          </>
        )}
        <div className="onb-actions">
          <button type="button" className="btn ghost" onClick={() => done()}>
            Skip
          </button>
          <span className="onb-spacer" />
          {step > 0 && (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          {step < 2 ? (
            <button type="button" className="btn primary" onClick={() => setStep(step + 1)}>
              Next
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => done()}>
                I use Ollama
              </button>
              <button type="button" className="btn primary" onClick={() => done('providers')}>
                Open Providers
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
