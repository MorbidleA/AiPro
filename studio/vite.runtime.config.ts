import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Web SCADA çalışma zamanı: scada-service/wwwroot içine derlenir
export default defineConfig({
  root: resolve(__dirname, 'runtime'),
  base: './',
  build: {
    outDir: resolve(__dirname, '../scada-service/wwwroot'),
    emptyOutDir: true,
  },
  server: {
    proxy: { '/api': 'http://localhost:8080' },
  },
})
