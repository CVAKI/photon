export interface WorkspaceInfo {
  root: string
  /** Extra folders the file tools may use. */
  allowed: string[]
  /** True when PHOTON_WORKSPACE decides the folder at start. */
  locked: boolean
}

export interface DirEntry {
  name: string
  dir: boolean
}
