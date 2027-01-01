import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const realRoot = fs.realpathSync(__dirname);
// Align CWD with realpath when launched through a Windows directory junction (e.g. C:\Users\kacva -> C:\Users\vadym)
if (process.cwd() !== realRoot) {
  process.chdir(realRoot);
}

export default defineConfig({
  root: realRoot,
  resolve: {
    preserveSymlinks: false,
    alias: {
      '@': path.resolve(realRoot, 'src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
