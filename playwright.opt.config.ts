import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: 'music-existing-session.spec-opt.ts',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
});
