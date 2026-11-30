import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    environment: 'happy-dom',
    globals: true,
    include: ['**/*.test.ts', '**/*.test.tsx'],
    exclude: ['tests/**', 'node_modules/**', 'dist/**', '.opencode/**'],
    passWithNoTests: true,
    // A fork-per-CPU pool starves on a loaded machine (12 logical CPUs
    // shared with other builds) and workers die with "Timeout waiting
    // for worker to respond" before they answer the first RPC. Two
    // forks keep every file completing; the suite is small enough that
    // the wall clock is acceptable.
    pool: 'forks',
    maxWorkers: 2,
    testTimeout: 30_000,
    teardownTimeout: 30_000,
  },
});
