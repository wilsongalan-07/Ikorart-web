import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// base './' para que la página funcione en cualquier carpeta (GitHub Pages, Netlify o un hosting)
export default defineConfig({
  base: './',
  plugins: [react()],
})
