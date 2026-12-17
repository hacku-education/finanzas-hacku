import { defineConfig } from 'vitest/config'
import path from 'node:path'

// Mirrors the "@/*" -> "./src/*" path from tsconfig.json so tests can import
// server actions/libs the same way the app does, without adding a runtime
// dependency (no vite-tsconfig-paths needed for a single alias).
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
