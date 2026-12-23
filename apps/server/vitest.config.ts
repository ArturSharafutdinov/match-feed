import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // Tests use one database per file, so files must not share a process.
    fileParallelism: false,
  },
});
