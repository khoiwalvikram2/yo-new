import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  const port = Number(env.VITE_PORT || env.PORT || 5179)
  const apiTarget = env.VITE_DEV_API_TARGET || 'http://localhost:4003'
  return {
    plugins: [
      react(),
      // The first title before the settings arrive: the build's site name, else empty so the browser shows the
      // address. Never a product name: a reload showed "NOVA" in every tenant's tab (owner 2026-12-28).
      {
        name: 'html-transform',
        transformIndexHtml(html) {
          return html.replace(
            /%VITE_API_APP_NAME%/g,
            env.VITE_API_APP_NAME || ''
          )
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom', 'react-is'],
      alias: {
        '@': '/src',
      },
    },
    server: {
      port: Number.isFinite(port) ? port : 5179,
      strictPort: true,
      host: true,
      // user02 talks to user-backend through this proxy, so its requests are same-origin and
      // user-backend's CORS list does not need this port.
      proxy: {
        '/graphql': { target: apiTarget, changeOrigin: true, ws: true },
        '/api': { target: apiTarget, changeOrigin: true },
        // Live chat: the support API paths nginx forwards on the servers (/support/live is its websocket).
        '^/support/(public|bootstrap|conversations|attachments|presence|settings|live)(/|$)': { target: apiTarget, changeOrigin: true, ws: true },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            // Keep React core together to avoid multiple instances
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],
            'ui-vendor': ['antd', '@ant-design/icons', 'lucide-react'],
            'utils-vendor': ['axios', 'zod', 'sonner'],
            'i18n-vendor': ['i18next', 'react-i18next'],
            'socket-vendor': ['socket.io-client'],
          },
        },
      },
      chunkSizeWarningLimit: 1000, // Increase limit to 1MB for large assets
    },
    define: {
      // The build's site name, empty when not set (the tenant's own name comes from the settings).
      'import.meta.env.VITE_API_APP_NAME': JSON.stringify(
        env.VITE_API_APP_NAME || ''
      ),
    },
  }
})
