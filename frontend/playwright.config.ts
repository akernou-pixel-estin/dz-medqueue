import { randomBytes } from 'node:crypto';
import { defineConfig, devices } from '@playwright/test';

// Secrets de test tirés au hasard à chaque lancement : rien à écrire dans le dépôt.
process.env.E2E_PASSWORD ??= `Aa1!${randomBytes(12).toString('hex')}`;
const secret = (process.env.E2E_JWT ??= randomBytes(32).toString('hex'));

process.env.E2E_API = 'http://127.0.0.1:8011';

export default defineConfig({
  testDir: 'e2e',
  globalSetup: './e2e/setup.ts',
  timeout: 25_000,
  expect: { timeout: 8_000 },
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    channel: process.env.CI ? undefined : 'msedge',
    baseURL: 'http://localhost:5191',
    locale: 'fr-FR',
    timezoneId: 'Africa/Algiers',
    trace: 'retain-on-failure',
  },
  projects: [
    // D'abord les écrans, sans rien modifier, puis les parcours qui changent la file.
    { name: 'ecrans', testMatch: 'screens.spec.ts', fullyParallel: true },
    {
      name: 'parcours',
      testMatch: ['journeys.spec.ts', 'blockages.spec.ts'],
      dependencies: ['ecrans'],
    },
  ],
  workers: process.env.CI ? 2 : 6,
  webServer: [
    {
      command: 'node e2e/api.mjs',
      url: `${process.env.E2E_API}/health`,
      env: {
        SEED_PASSWORD: process.env.E2E_PASSWORD,
        JWT_SECRET: secret,
      },
      gracefulShutdown: { signal: 'SIGTERM', timeout: 2000 },
      timeout: 60_000,
    },
    {
      // La version construite, comme en ligne, et non le serveur de développement.
      command: `npx vite build --outDir node_modules/.e2e --logLevel error && npx vite preview --outDir node_modules/.e2e --port 5191 --strictPort`,
      url: 'http://localhost:5191',
      env: { VITE_API_URL: process.env.E2E_API },
    },
  ],
});
