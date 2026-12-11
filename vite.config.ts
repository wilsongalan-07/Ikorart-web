import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// base './' para que la página funcione en cualquier carpeta (GitHub Pages, Netlify o un hosting).
// Páginas: index.html (inicio con la flor), catalogo.html (catálogo, precios y pagos)
// y panel.html (métricas privadas, sin enlaces ni indexación).
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        inicio: resolve(import.meta.dirname, 'index.html'),
        catalogo: resolve(import.meta.dirname, 'catalogo.html'),
        panel: resolve(import.meta.dirname, 'panel.html'),
      },
    },
  },
})
