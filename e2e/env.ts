// Everything the E2E server runs with. Real services are switched off on purpose: Stripe (the app
// then marks accepted quotes as paid, its built-in no-payment mode), email, Google. Storage goes to
// e2e/fake-storage.mjs and the database is a separate local one that is rebuilt for every run.

export const E2E_PORT = 4317;
export const STORAGE_PORT = 54399;
export const BASE_URL = `http://localhost:${E2E_PORT}`;

/** Local Postgres server (the Docker one from compose.yaml, or the CI service). */
const server = process.env.E2E_DB_SERVER ?? 'postgres://repairhub:repairhub@localhost:5432';
export const E2E_DB_NAME = 'repairhub_e2e';
export const E2E_DATABASE_URL = `${server}/${E2E_DB_NAME}`;
export const ADMIN_DATABASE_URL = `${server}/postgres`;

export const SUPER_ADMIN = { name: 'E2E Super Admin', email: 'e2e-admin@example.invalid' };
export const PASSWORD = 'e2e-pass-1234';

export const serverEnv: Record<string, string> = {
	DATABASE_URL: E2E_DATABASE_URL,
	ORIGIN: BASE_URL,
	BETTER_AUTH_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789',
	SUPABASE_URL: `http://127.0.0.1:${STORAGE_PORT}`,
	SUPABASE_SECRET_KEY: 'e2e-fake-storage-key',
	STORAGE_BUCKET: 'e2e-request-photos',
	CHAT_BUCKET: 'e2e-chat-images',
	SUPER_ADMIN_EMAIL: SUPER_ADMIN.email,
	// Explicitly empty, so values from a developer's .env can never leak into the run.
	STRIPE_SECRET_KEY: '',
	STRIPE_WEBHOOK_SECRET: '',
	REQUIRE_PAYOUT_ACCOUNT: 'false',
	RESEND_API_KEY: '',
	MAIL_FROM: '',
	GOOGLE_CLIENT_ID: '',
	GOOGLE_CLIENT_SECRET: '',
	CRON_SECRET: '',
	VERCEL: '',
	VERCEL_ENV: ''
};

/** Refuses anything but a local database server, so a misconfigured run can't hit Supabase. */
export function assertLocalDatabase(url: string) {
	const host = new URL(url).hostname;
	if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
		throw new Error(`E2E only runs against a local database, not ${host}`);
	}
}
