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
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (!normalized.includes('/node_modules/')) return undefined;

          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/react-router/') ||
            normalized.includes('/node_modules/react-router-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/@radix-ui/')) {
            return 'vendor-radix';
          }
          if (normalized.includes('/node_modules/@tanstack/')) {
            return 'vendor-query';
          }
          if (normalized.includes('/node_modules/@supabase/')) {
            return 'vendor-supabase';
          }
          if (
            normalized.includes('/node_modules/@codemirror/') ||
            normalized.includes('/node_modules/@uiw/') ||
            normalized.includes('/node_modules/@lezer/')
          ) {
            return 'vendor-codemirror';
          }
          if (normalized.includes('/node_modules/katex/')) {
            return 'vendor-katex';
          }
          if (
            /\/node_modules\/(react-markdown|remark-|rehype-|unified|mdast-|hast-|micromark|unist-)/.test(
              normalized,
            )
          ) {
            return 'vendor-markdown';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(realRoot, '..')],
    },
  },
});
