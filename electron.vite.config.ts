import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'

const shared = resolve(__dirname, 'src/shared')

export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    // node-pty is a native module: never bundle it
    build: { externalizeDeps: true, rollupOptions: { external: ['node-pty'] } }
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: { externalizeDeps: true }
  },
  renderer: {
    resolve: { alias: { '@shared': shared } },
    plugins: [react()]
  }
})
