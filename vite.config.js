import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/',
  build: {
    rollupOptions: {
      output: {
        // Libraries change rarely: separate files stay cached in visitors' browsers across site updates.
        manualChunks: {
          react: ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/functions'],
          firestore: ['firebase/firestore'],
        },
      },
    },
  },
})
