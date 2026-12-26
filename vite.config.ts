import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  // Relative paths let the build run from any folder, including GitHub Pages.
  base: './',
  plugins: [react()],
  // The second page is the panel that the Windows app draws over the game.
  build: { rollupOptions: { input: ['index.html', 'overlay.html'] } },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@counterstrat/demoparser'] },
})
