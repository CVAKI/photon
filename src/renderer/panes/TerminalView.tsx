import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { onTerminalExit, subscribeData } from '../terminalBus'
import { registerFocus } from '../focus'
import { useUi } from '../store/ui'
import { useTerminals } from '../store/terminals'
import { bufferToText, registerTerminalClear, registerTerminalText } from '../transcript'

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

function termTheme(): NonNullable<ConstructorParameters<typeof Terminal>[0]>['theme'] {
  return {
    background: cssVar('--bg-code'),
    foreground: cssVar('--text'),
    cursor: cssVar('--accent'),
    selectionBackground: cssVar('--bg-sel')
  }
}

interface Props {
  id: string
  active: boolean
}

// One xterm.js instance bound to one PTY. All tabs stay mounted (hidden) so scrollback survives tab switches.
export function TerminalView({ id, active }: Props): React.JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const term = useRef<Terminal | null>(null)
  const fit = useRef<FitAddon | null>(null)
  const search = useRef<SearchAddon | null>(null)
  const theme = useUi((s) => s.theme)
  const [find, setFind] = useState<string | null>(null) // null = search bar closed
  const activeRef = useRef(active)
  activeRef.current = active

  useEffect(() => {
    const el = host.current
    const api = window.photon?.term
    if (!el || !api) return

    const t = new Terminal({
      fontFamily: "'JetBrains Mono', 'Cascadia Mono', Consolas, monospace",
      fontSize: 13,
      cursorBlink: true,
      scrollback: 10000,
      allowProposedApi: true,
      ...(navigator.userAgent.includes('Windows')
        ? { windowsPty: { backend: 'conpty' as const } }
        : {}),
      theme: termTheme()
    })
    const f = new FitAddon()
    const s = new SearchAddon()
    t.loadAddon(f)
    t.loadAddon(s)
    t.open(el)
    try {
      const gl = new WebglAddon()
      gl.onContextLoss(() => gl.dispose())
      t.loadAddon(gl)
    } catch {
      // WebGL unavailable: xterm falls back to its DOM/canvas renderer
    }
    term.current = t
    fit.current = f
    search.current = s

    // Copy / paste / find. Ctrl+C copies only when text is selected, otherwise it is a normal interrupt.
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !e.ctrlKey) return true
      const k = e.key.toLowerCase()
      if (k === 'c' && (e.shiftKey || t.hasSelection()) && !e.altKey) {
        void window.photon?.clipboard.write(t.getSelection())
        return false
      }
      if (k === 'v' && !e.altKey) {
        e.preventDefault() // or the browser pastes a second time
        paste()
        return false
      }
      if (k === 'f' && !e.altKey && !e.shiftKey) {
        setFind((v) => (v === null ? '' : null))
        return false
      }
      return true
    })

    // Right-click: copy the selection, or paste when nothing is selected (a setting).
    // Ctrl+V reads through the same bridge.
    const paste = (): void => {
      void window.photon?.clipboard.read().then((txt) => {
        if (txt) t.paste(txt)
      })
    }
    const onMenu = (e: MouseEvent): void => {
      if (!useUi.getState().rightClickPaste) return
      e.preventDefault()
      if (t.hasSelection()) {
        void window.photon?.clipboard.write(t.getSelection())
        t.clearSelection()
      } else paste()
      t.focus()
    }
    el.addEventListener('contextmenu', onMenu)

    const sendSize = (): void => {
      if (t.cols > 0 && t.rows > 0) api.resize(id, t.cols, t.rows)
    }
    const refit = (): void => {
      // skip while hidden / collapsed so text does not reflow to a tiny width
      if (!activeRef.current || el.clientWidth < 120 || el.clientHeight < 40) return
      f.fit()
    }

    // both sides must forget the same lines
    const wipe = (): void => {
      t.clear()
      api.clear(id)
    }

    // A new shell can leave a second prompt behind, so the Agent tab is cleared once it has gone quiet.
    let startClear = useTerminals.getState().tabs.some((x) => x.id === id && x.agent && !x.job)
    let quiet: ReturnType<typeof setTimeout> | null = null
    // an earlier version saved the terminal text to disk: remove what it left
    try {
      localStorage.removeItem('photon-agent-terminal')
    } catch {
      // storage unavailable: nothing to remove
    }

    t.onData((d) => {
      // xterm also sends replies to the shell's questions here; only Enter means a command was run
      if (d === '\r') startClear = false
      api.write(id, d)
    })
    t.onResize(sendSize)
    const offData = subscribeData(id, (d) => {
      t.write(d)
      if (!startClear) return
      if (quiet) clearTimeout(quiet)
      quiet = setTimeout(() => {
        startClear = false
        // after what is still queued has been drawn
        t.write('', wipe)
      }, 1000)
    })
    const offExit = onTerminalExit((tid, code) => {
      if (tid !== id) return
      t.write(`\r\n\x1b[90m[process exited with code ${code}]\x1b[0m\r\n`)
      useTerminals.getState().markExited(id, code)
    })
    const ro = new ResizeObserver(refit)
    ro.observe(el)
    void document.fonts.ready.then(() => {
      refit()
      sendSize()
    })
    refit()
    sendSize()
    const offText = registerTerminalText(id, () => bufferToText(t.buffer.active))
    const offClear = registerTerminalClear(id, wipe)
    const offFocus = registerFocus('terminal', () => {
      if (activeRef.current) t.focus()
    })

    return () => {
      if (quiet) clearTimeout(quiet)
      offText()
      offClear()
      offFocus()
      offData()
      offExit()
      el.removeEventListener('contextmenu', onMenu)
      ro.disconnect()
      t.dispose()
      term.current = null
      fit.current = null
      search.current = null
    }
  }, [id])

  // Follow the dark/light theme.
  useEffect(() => {
    if (term.current) term.current.options.theme = termTheme()
  }, [theme])

  // When this tab becomes visible, refit and focus it.
  useEffect(() => {
    if (!active) return
    const h = setTimeout(() => {
      fit.current?.fit()
      term.current?.focus()
    }, 0)
    return () => clearTimeout(h)
  }, [active])

  return (
    <div className="term-view" hidden={!active}>
      {find !== null && (
        <div className="term-find">
          <input
            autoFocus
            value={find}
            placeholder="Find…"
            onChange={(e) => {
              setFind(e.target.value)
              search.current?.findNext(e.target.value, { incremental: true })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) search.current?.findPrevious(find)
                else search.current?.findNext(find)
              } else if (e.key === 'Escape') {
                setFind(null)
                term.current?.focus()
              }
            }}
          />
          <button className="tb-btn sm" title="Close (Esc)" onClick={() => setFind(null)}>
            ×
          </button>
        </div>
      )}
      <div className="terminal-host" ref={host} />
    </div>
  )
}
