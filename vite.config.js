import app from "@app/vite-plugin"
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    app({
      // Support for legacy code that imports the app SDK with @/integrations, @/entities, etc.
      // can be removed if the code has been updated to use the new SDK imports from @app/sdk
      legacySDKImports: process.env.APP_LEGACY_SDK_IMPORTS === 'true',
      hmrNotifier: true,
      navigationNotifier: true,
      analyticsTracker: true,
      visualEditAgent: true
    }),
    react(),
  ]
});
