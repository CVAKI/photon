import { NAV_ITEMS, useUi, type NavId } from '../store/ui'
import { Icon } from './icons'

const TOP: NavId[] = ['chat', 'skills', 'memory', 'providers', 'tools', 'dashboard']

interface Props {
  terminalOpen: boolean
  onToggleTerminal: () => void
}

// Tool-window stripe: sections on top; terminal toggle and settings at the bottom.
export function NavRail({ terminalOpen, onToggleTerminal }: Props): React.JSX.Element {
  const { nav, setNav } = useUi()
  const label = (id: NavId): string => NAV_ITEMS.find((n) => n.id === id)?.label ?? id
  const item = (id: NavId): React.JSX.Element => (
    <button
      key={id}
      type="button"
      className={`nav-item${nav === id ? ' on' : ''}`}
      title={label(id)}
      aria-label={label(id)}
      aria-current={nav === id ? 'page' : undefined}
      onClick={() => setNav(id)}
    >
      <Icon name={id} className="nav-icon" />
    </button>
  )
  return (
    <aside className="stripe" aria-label="Sections">
      <nav className="stripe-nav">{TOP.map(item)}</nav>
      <nav className="stripe-nav">
        <button
          type="button"
          className={`nav-item dock-btn${terminalOpen ? ' on' : ''}`}
          title="Toggle terminal (Ctrl+`)"
          aria-label="Toggle terminal"
          aria-pressed={terminalOpen}
          onClick={onToggleTerminal}
        >
          <Icon name="terminal" className="nav-icon" />
        </button>
        {item('settings')}
      </nav>
    </aside>
  )
}
