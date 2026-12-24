export type UpdateState =
  | { phase: 'available' | 'ready'; version: string }
  | { phase: 'downloading' | 'failed'; version: string; percent: number }

export type UpdateAction = 'download' | 'install' | 'later'
