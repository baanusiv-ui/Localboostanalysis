import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/ui/*.test.tsx'], environment: 'jsdom', testTimeout: 60_000, hookTimeout: 60_000,
  maxWorkers: 1, isolate: true } });
