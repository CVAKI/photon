import { useEffect, useState } from 'react'

export function LinuxSetup(): React.JSX.Element {
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [log, setLog] = useState('')
  useEffect(() => {
    const read = (): void => void window.photon?.linux.log().then(setLog)
    read()
    const timer = setInterval(read, 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    void window.photon?.linux.ready().then(setReady)
  }, [])
  const setup = async (): Promise<void> => {
    setBusy(true)
    setMessage('Setting up. This can take several minutes.')
    try {
      const r = await window.photon!.linux.setup()
      setMessage(r.message)
      setReady(r.ok)
    } catch (e) {
      setMessage(String(e))
    }
    setBusy(false)
  }
  return (
    <div className="tool-token">
      <p className="hint">
        Linux shell: an Ubuntu of Photon&apos;s own for tools such as nmap. The agent asks before
        every command.
      </p>
      {ready ? (
        <p className="hint">Ready.</p>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={() => void setup()}>
          {busy ? 'Setting up…' : 'Set up Linux shell'}
        </button>
      )}
      {message && <pre className="tool-msg">{message}</pre>}
      {log && (
        <details open>
          <summary>Log</summary>
          <pre className="tool-msg" style={{ maxHeight: 220, overflow: 'auto' }}>
            {log}
          </pre>
        </details>
      )}
    </div>
  )
}
