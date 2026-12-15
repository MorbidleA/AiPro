import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Tek dosya: dist-tek/index.html çift tıklanınca tarayıcıda açılır (sunucu gerekmez)
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  build: { outDir: 'dist-tek' },
})
