export function PanelHead({
  title,
  children
}: {
  title: string
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="tp-head">
      <span>{title}</span>
      <div className="sp" />
      {children}
    </div>
  )
}
