import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/original-pos/src/__tests__/*.test.ts'], environment: 'node' } });
