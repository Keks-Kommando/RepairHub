import { defineConfig, devices } from '@playwright/test';
import { BASE_URL, E2E_PORT, serverEnv, STORAGE_PORT } from './e2e/env.ts';

// #58 end-to-end tests: `pnpm test:e2e`. One worker, because the flows share one database and
// the per-IP rate limits.
export default defineConfig({
	testDir: 'e2e',
	globalSetup: './e2e/global-setup.ts',
	fullyParallel: false,
	workers: 1,
	retries: process.env.CI ? 1 : 0,
	timeout: 90_000,
	expect: { timeout: 15_000 },
	reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
	use: {
		baseURL: BASE_URL,
		locale: 'de-DE',
		timezoneId: 'Europe/Berlin',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure',
		// #60: the PWA service worker must not cache or intercept anything during the flows.
		serviceWorkers: 'block'
	},
	projects: [
		{
			name: 'desktop',
			testIgnore: /layout\.spec\.ts/,
			use: { ...devices['Desktop Chrome'] }
		},
		{
			// Flows 1–3 once more on a phone-sized screen (Chromium with iPhone metrics), plus the
			// sideways-scroll guard for every logged-in page (#59), and swiping (#62).
			name: 'mobile',
			testMatch: /(marketplace|layout|swipe)\.spec\.ts/,
			use: { ...devices['iPhone 13'], browserName: 'chromium' }
		}
	],
	webServer: [
		{
			command: 'node e2e/fake-storage.mjs',
			url: `http://127.0.0.1:${STORAGE_PORT}/__files`,
			reuseExistingServer: false
		},
		{
			command: `node ./node_modules/vite/bin/vite.js dev --port ${E2E_PORT} --strictPort`,
			// A static file: the database is created by globalSetup, which runs after the servers start.
			url: `${BASE_URL}/robots.txt`,
			env: serverEnv,
			timeout: 120_000,
			reuseExistingServer: false
		}
	]
});
