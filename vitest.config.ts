import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'backend/**/*.test.ts', 'apps/mobile/src/**/*.test.ts'],
    environment: 'node',
  },
});
