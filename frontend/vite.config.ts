import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

const realRoot = fs.realpathSync(__dirname);
// Align CWD with realpath when launched through a Windows directory junction (e.g. C:\Users\kacva -> C:\Users\vadym)
if (process.cwd() !== realRoot) {
  process.chdir(realRoot);
}

export default defineConfig({
  root: realRoot,
  cacheDir: path.resolve(realRoot, 'node_modules/.vite'),
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    preserveSymlinks: false,
    alias: {
      '@': path.resolve(realRoot, 'src'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(realRoot, '..')],
    },
  },
});
