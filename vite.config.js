import path from 'path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// CSP injectée uniquement dans le build de production : en dev, Vite a besoin
// de ws: (HMR) et de scripts inline (react-refresh) qui la violeraient.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "manifest-src 'self'",
].join('; ')

const cspPlugin = {
  name: 'inject-csp',
  apply: 'build',
  transformIndexHtml(html) {
    return html.replace(
      '<meta name="viewport"',
      `<meta http-equiv="Content-Security-Policy" content="${CSP}" />\n    <meta name="viewport"`,
    )
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    cspPlugin,
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    proxy: {
      // API locale : serveur Express + MySQL (server/)
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
