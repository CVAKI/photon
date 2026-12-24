/** Colours the two-line prompt. Everything else is shown as it came. */
export function LinuxText({ text }: { text: string }): React.JSX.Element {
  return (
    <>
      {text.split('\n').map((line, i) => {
        const br = i ? '\n' : ''
        const top = /^┌──\((.+?)\)-\[(.*)\]$/.exec(line)
        if (top)
          return (
            <span key={i} className="lx-frame">
              {br}┌──(<span className="lx-user">{top[1]}</span>)-[{top[2]}]
            </span>
          )
        if (line.startsWith('└─# '))
          return (
            <span key={i}>
              {br}
              <span className="lx-frame">└─</span>
              <span className="lx-user"># </span>
              <span className="lx-cmd">{line.slice(4)}</span>
            </span>
          )
        return <span key={i}>{br + line}</span>
      })}
    </>
  )
}
