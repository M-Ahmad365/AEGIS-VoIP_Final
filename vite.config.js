import { defineConfig } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

export default defineConfig({
  plugins: [
    basicSsl() // Enables HTTPS with self-signed certificate
  ],
  server: {
    host: true, // Listen on all addresses
    https: true, // Enable HTTPS
    allowedHosts: [
      '.trycloudflare.com', // Allow all Cloudflare tunnel subdomains
      'localhost',
      '127.0.0.1',
      '.ngrok-free.dev',
      '.ngrok.io'
    ]
  }
})
