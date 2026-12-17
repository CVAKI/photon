// Tiny registry so keyboard shortcuts can focus panes without prop drilling.
type Target = 'terminal' | 'chat'
const handlers: Partial<Record<Target, () => void>> = {}

export function registerFocus(target: Target, fn: () => void): () => void {
  handlers[target] = fn
  return () => {
    if (handlers[target] === fn) delete handlers[target]
  }
}

export function focusPane(target: Target): void {
  handlers[target]?.()
}
