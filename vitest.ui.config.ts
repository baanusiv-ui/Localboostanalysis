import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/ui/*.test.tsx'], exclude: ['tests/ui/canonical-pos.test.tsx'], environment: 'jsdom', testTimeout: 120_000, hookTimeout: 60_000,
  maxWorkers: 1, isolate: true } });
