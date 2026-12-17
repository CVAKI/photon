/// <reference types="vite/client" />
import type { PhotonApi } from '../shared/bridge'

declare global {
  interface Window {
    /** Undefined when the UI is opened outside Electron (e.g. in a plain browser for testing). */
    photon?: PhotonApi
  }
}
