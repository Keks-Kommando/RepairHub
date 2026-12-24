import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-vercel';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Frankfurt, next to the Supabase database (DSGVO, low latency).
			adapter: adapter({ regions: ['fra1'] })
		})
	],
	test: {
		expect: { requireAssertions: true },
		// `pnpm test --coverage`: server logic and the pure helpers next to it.
		coverage: {
			provider: 'v8',
			include: ['src/lib/**/*.ts'],
			exclude: ['src/lib/**/*.spec.ts', 'src/lib/server/db/**'],
			reporter: ['text-summary', 'text']
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.db.spec.ts']
				}
			},
			{
				// Server logic against a real, throwaway Postgres database (src/test/db-global-setup.ts)
				// with Stripe faked. One file at a time, because they share that database.
				extends: './vite.config.ts',
				test: {
					name: 'db',
					environment: 'node',
					include: ['src/**/*.db.spec.ts'],
					globalSetup: ['src/test/db-global-setup.ts'],
					setupFiles: ['src/test/db-setup.ts'],
					fileParallelism: false,
					testTimeout: 20_000,
					hookTimeout: 60_000
				}
			}
		]
	}
});
