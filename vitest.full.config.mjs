import { defineConfig } from 'vitest/config';
import { discoverTestSuites } from './scripts/test-inventory.mjs';
export default defineConfig({test:{include:discoverTestSuites().vitest,environment:'node',maxWorkers:1,testTimeout:120000,hookTimeout:60000}});
