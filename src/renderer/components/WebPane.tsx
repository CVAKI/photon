import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Icon } from './icons'
import { InspectorPanel } from './InspectorPanel'

/** WO-029: the web view is a third screen of the Agent tab, next to PowerShell and Linux. */
export const useWeb = create<{ show: boolean; url: string; handoff: string }>(() => ({
  show: false,
  url: '',
  handoff: ''
}))

// the agent opening or changing a page switches to it, as a Linux command switches to Linux
window.photon?.web.onState((s) => useWeb.setState({ show: s.open, url: s.url, handoff: s.handoff }))

export function WebScreen(): React.JSX.Element {
  const url = useWeb((s) => s.url)
  const handoff = useWeb((s) => s.handoff)
  const box = useRef<HTMLDivElement>(null)
  const [inspect, setInspect] = useState(false)

  // the page is a native view laid over this box, so tell the app where the box is
  useEffect(() => {
    const el = box.current
    if (!el) return
    const send = (r: { x: number; y: number; width: number; height: number }): void =>
      window.photon?.web.bounds({
        x: Math.round(r.x),
        y: Math.round(r.y),
        width: Math.round(r.width),
        height: Math.round(r.height)
      })
    const update = (): void => send(el.getBoundingClientRect())
    const watch = new ResizeObserver(update)
    watch.observe(el)
    update()
    return () => {
      watch.disconnect()
      send({ x: 0, y: 0, width: 0, height: 0 })
    }
  }, [])

  return (
    <div className="web-screen">
      <div className="web-bar">
        <button
          type="button"
          className="tb-btn sm"
          title="Refresh the page"
          aria-label="Refresh the page"
          disabled={!url}
          onClick={() => window.photon?.web.reload()}
        >
          <Icon name="refresh" />
        </button>
        <span className="web-url" title={url}>
          {url || 'No page yet. Ask the agent to open one.'}
        </span>
        {url && (
          <button
            type="button"
            className="tb-btn sm"
            aria-pressed={inspect}
            title="Inspector"
            onClick={() => setInspect(!inspect)}
          >
            {'{ }'}
          </button>
        )}
        {url && (
          <button
            type="button"
            className="tb-btn sm"
            title="Close the page and stop the agent"
            aria-label="Close the page and stop the agent"
            onClick={() => window.photon?.web.stop()}
          >
            <Icon name="close" />
          </button>
        )}
      </div>
      {handoff && (
        <div className="handoff" role="alert">
          <span>Your turn: {handoff}</span>
          <button type="button" onClick={() => window.photon?.web.handoff(true)}>
            Done
          </button>
          <button type="button" onClick={() => window.photon?.web.handoff(false)}>
            Can’t do this
          </button>
        </div>
      )}
      <div ref={box} className="web-box" />
      {url && inspect && <InspectorPanel />}
    </div>
  )
}
