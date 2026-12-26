// setupFile of the `db` project. Every server module reads its settings from `$app/env/private`;
// here that is a fixed test environment, so a developer's .env (live database, Stripe keys) can
// never be used by a unit test. Stripe itself is replaced by the in-memory fake (fake-payments.ts).
import { afterEach, beforeEach, inject, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
	// db/index.ts refuses an empty URL; postgres-js only connects on the first query, so a dead
	// address is fine when the suites are skipped.
	DATABASE_URL: inject('unitDbUrl') || 'postgres://unavailable@127.0.0.1:1/none',
	ORIGIN: 'http://localhost:5173',
	BETTER_AUTH_SECRET: 'unit-test-only-secret-not-used-anywhere-else-0123456789',
	// Any value switches the payment flows on; the fake below makes sure no call leaves the process.
	STRIPE_SECRET_KEY: 'sk_test_unit_fake',
	STRIPE_WEBHOOK_SECRET: '',
	REQUIRE_PAYOUT_ACCOUNT: false,
	SUPABASE_URL: undefined,
	SUPABASE_SECRET_KEY: undefined,
	STORAGE_BUCKET: 'unit-request-photos',
	CHAT_BUCKET: 'unit-chat-images',
	SUPER_ADMIN_EMAIL: undefined,
	RESEND_API_KEY: undefined,
	RESEND_API_URL: 'http://127.0.0.1:1',
	MAIL_FROM: undefined,
	GOOGLE_CLIENT_ID: undefined,
	GOOGLE_CLIENT_SECRET: undefined,
	CRON_SECRET: undefined
}));

vi.mock('#lib/server/payments.ts', () => import('./fake-payments.ts'));

beforeEach(async () => {
	const { stripeFake } = await import('./fake-payments.ts');
	stripeFake.reset();
});

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});
