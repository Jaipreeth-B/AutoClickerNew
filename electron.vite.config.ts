import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: { build: { minify: true } },
  preload: { build: { minify: true } },
  renderer: {
    plugins: [react()],
    build: {
      minify: true,
      // The page's security policy only allows fonts from files.
      assetsInlineLimit: 0,
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          overlay: resolve('src/renderer/overlay.html')
        }
      }
    }
  }
})
