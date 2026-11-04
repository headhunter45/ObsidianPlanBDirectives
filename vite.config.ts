import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'fs';
import path from 'path';

const PORT_FILE = path.resolve(__dirname, '.api-port');

function getApiTarget(): string {
  if (fs.existsSync(PORT_FILE)) {
    try {
      const port = fs.readFileSync(PORT_FILE, 'utf-8').trim();
      if (port && !isNaN(Number(port))) {
        return `http://localhost:${port}`;
      }
    } catch {}
  }
  return 'http://localhost:3001';
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // When port 5173 is in use, automatically increment until a free port is found
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        // Dynamically routes each request to whatever port the backend API found and bound to
        router: () => getApiTarget(),
      },
    },
  },
});
