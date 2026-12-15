import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// base './' -> dist klasörü herhangi bir yerden (dosya veya IIS / hizmet altından) açılabilir.
export default defineConfig({
  base: './',
  plugins: [react()],
})
