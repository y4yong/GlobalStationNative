import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const adminTsconfig = readFileSync(new URL('./tsconfig.json', import.meta.url), 'utf8');

export default defineConfig({
  plugins: [react()],
  esbuild: {
    tsconfigRaw: adminTsconfig,
  },
  server: {
    port: 5173,
    proxy: {
      '/api/v1': {
        target: 'https://d3lbgtalyo6suh.cloudfront.net',
        changeOrigin: true,
        secure: true,
      },
    },
  },
});
