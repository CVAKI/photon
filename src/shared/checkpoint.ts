export interface Checkpoint {
  id: string
  label: string
  /** Milliseconds since 1970. */
  time: number
}

export interface CheckpointList {
  items: Checkpoint[]
  /** Why there are none, when checkpoints cannot work here. */
  problem?: string
}

/** What a restore would do to the files, compared with how they are now. */
export interface RestorePlan {
  changed: string[]
  /** Deleted since the checkpoint: they come back. */
  returned: string[]
  /** Created since the checkpoint: they are removed. */
  removed: string[]
}
