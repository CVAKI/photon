import logo from '../assets/logo.png'

/** The Phot(γ)n logo, circling: shown wherever something is running. */
export function LogoSpinner({ size = 14 }: { size?: number }): React.JSX.Element {
  return (
    <img
      className="logo-spin"
      src={logo}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
    />
  )
}
