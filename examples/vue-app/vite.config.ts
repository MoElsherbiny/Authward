import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// In development, Vite serves the screens and sends auth requests on to the Express
// server on port 3000. In production, that server serves the built files itself.
export default defineConfig({
  plugins: [vue()],
  server: { proxy: { '/api/auth': 'http://localhost:3000' } },
})
