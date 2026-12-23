import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // База у тестов одна на файл, поэтому файлы не должны делить процесс.
    fileParallelism: false,
  },
});
