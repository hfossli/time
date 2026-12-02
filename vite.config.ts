import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { timeApi } from './server/vite-plugin.ts';

export default defineConfig({
  plugins: [react(), timeApi()],
  server: { port: 5173 },
  build: { target: 'es2024' },
});
