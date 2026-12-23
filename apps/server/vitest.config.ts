import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./src/test/setup.ts'],
    // База у тестов одна на файл, поэтому файлы не должны делить процесс.
    fileParallelism: false,
    // Vitest 4 сам dist не исключает, а после сборки там лежат копии тестов.
    exclude: [...configDefaults.exclude, '**/dist/**'],
  },
});
