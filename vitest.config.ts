import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@spotmypic/shared-types': path.resolve(__dirname, 'packages/shared-types/src/index.ts'),
      '@spotmypic/configuration': path.resolve(__dirname, 'packages/configuration/src/index.ts'),
      '@spotmypic/permissions': path.resolve(__dirname, 'packages/permissions/src/index.ts'),
      '@spotmypic/validation': path.resolve(__dirname, 'packages/validation/src/index.ts'),
      '@spotmypic/ui': path.resolve(__dirname, 'packages/ui/src/index.ts'),
      '@spotmypic/sdk': path.resolve(__dirname, 'packages/sdk/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: [
      'packages/*/tests/**/*.test.ts',
      'apps/api/tests/**/*.test.ts',
      'apps/desktop/tests/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
    testTimeout: 45000,
    hookTimeout: 45000,
  },
});
