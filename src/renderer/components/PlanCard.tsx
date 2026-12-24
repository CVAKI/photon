import { useState } from 'react'
import { useChat, type ChatItem } from '../store/chat'

/** WO-018: the plan, editable until it is run. */
export function PlanCard({
  item
}: {
  item: Extract<ChatItem, { kind: 'plan' }>
}): React.JSX.Element {
  const { runPlan, busy } = useChat()
  const [steps, setSteps] = useState(item.steps)
  const locked = !!item.done
  const change = (next: string[]): void => setSteps(next)
  const up = (n: number): void => {
    const next = [...steps]
    ;[next[n - 1], next[n]] = [next[n]!, next[n - 1]!]
    change(next)
  }
  const filled = steps.map((s) => s.trim()).filter(Boolean)
  return (
    <div className="plan-card" role="group" aria-label="Plan">
      <strong>{locked ? 'Plan (sent)' : 'Plan: edit, then run'}</strong>
      {steps.map((s, n) => (
        <div key={n} className="plan-step">
          <span>{n + 1}.</span>
          <textarea
            rows={1}
            value={s}
            disabled={locked}
            aria-label={`Step ${n + 1}`}
            onChange={(e) => change(steps.map((x, i) => (i === n ? e.target.value : x)))}
          />
          {!locked && (
            <>
              <button
                type="button"
                className="tb-btn sm"
                title="Move up"
                disabled={n === 0}
                onClick={() => up(n)}
              >
                ↑
              </button>
              <button
                type="button"
                className="tb-btn sm"
                title="Remove step"
                onClick={() => change(steps.filter((_, i) => i !== n))}
              >
                ×
              </button>
            </>
          )}
        </div>
      ))}
      {!locked && (
        <div className="approval-buttons">
          <button
            type="button"
            className="btn primary"
            disabled={busy || !filled.length}
            onClick={() => runPlan(item.id, filled)}
          >
            Run
          </button>
        </div>
      )}
    </div>
  )
}
