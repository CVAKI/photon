import { useEffect, useRef, useState } from 'react'

/** Follows the Linux shell. Stays on for a moment after a command, so short ones can be read. */
export function useLinuxScreen(): { on: boolean; running: boolean; text: string } {
  const [state, setState] = useState({ on: false, running: false, text: '' })
  const last = useRef({ text: '', until: 0 })
  useEffect(() => {
    const timer = setInterval(() => {
      void window.photon?.linux.screen().then(({ running, text }) => {
        // new text also counts: a command can start and end between two looks
        if (running || (text && text !== last.current.text))
          last.current = { text, until: Date.now() + 4000 }
        const on = running || Date.now() < last.current.until
        setState((s) =>
          s.on === on && s.running === running && s.text === text ? s : { on, running, text }
        )
      })
    }, 300)
    return () => clearInterval(timer)
  }, [])
  return state
}
