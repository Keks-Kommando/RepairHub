import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	DATABASE_URL: { description: 'The database connection string.' },
	ORIGIN: {
		description: 'The app origin (base URL), e.g. `http://localhost:5173`.'
	},
	BETTER_AUTH_SECRET: {
		description:
			'Secret used to sign tokens. For production use 32 characters generated with high entropy. See [Better Auth installation](https://www.better-auth.com/docs/installation).'
	},
	SUPABASE_URL: {
		description:
			'Supabase project URL for file storage, e.g. `https://abcd.supabase.co`. Without it, photo uploads are disabled.',
		// Only the origin: the "API URL" Supabase shows ends in `/rest/v1/`, which storage can't use.
		schema: (value) => (value ? new URL(value).origin : undefined)
	},
	SUPABASE_SECRET_KEY: {
		description:
			'Supabase secret key (`sb_secret_…`) or legacy `service_role` key. Server only, never sent to the browser.',
		schema: (value) => value || undefined
	},
	STRIPE_SECRET_KEY: {
		description:
			'Stripe secret key (`sk_test_…`). Without it, Stripe is off: no payout onboarding, and anyone can send quotes.',
		schema: (value) => value || undefined
	},
	STRIPE_WEBHOOK_SECRET: {
		description:
			'Signing secret (`whsec_…`) of the Stripe webhook endpoint `/api/stripe/webhook` (Connect events).',
		schema: (value) => value || undefined
	},
	REQUIRE_PAYOUT_ACCOUNT: {
		description:
			'`true` = repairers need an active Stripe payout account to send quotes (Technical.md 3.5). Off by default, so the whole app can be used for testing without one.',
		schema: (value) => value === 'true'
	},
	SUPER_ADMIN_EMAIL: {
		description:
			'Email of the one super admin account (#64). It is always admin, no other admin can change it, and it gets the extra tools in /admin. Empty = no super admin.',
		schema: (value) => value?.trim().toLowerCase() || undefined
	},
	CRON_SECRET: {
		description:
			'Secret for the daily background jobs at `/api/cron` (#49). Vercel Cron sends it as `Authorization: Bearer …`. At least 16 random characters. Empty = endpoint off.',
		schema: (value) => value || undefined
	},
	STORAGE_BUCKET: {
		description:
			'Storage bucket for request photos. Use a separate one for local development, e.g. `request-photos-dev`.',
		schema: (value) => value || 'request-photos'
	},
	RESEND_API_KEY: {
		description:
			'Resend API key (`re_…`) for emails (#51). Without it (or without MAIL_FROM) no email is sent; they are only listed under Admin → Einrichtung.',
		schema: (value) => value || undefined
	},
	MAIL_FROM: {
		description:
			'Sender for emails, on a domain verified in Resend, e.g. `RepairHub <hallo@repairhub.de>`.',
		schema: (value) => value?.trim() || undefined
	},
	RESEND_API_URL: {
		description:
			'Only for tests: another address for the Resend API (a local mock). Defaults to `https://api.resend.com`.',
		schema: (value) => (value || 'https://api.resend.com').replace(/\/$/, '')
	},
	GOOGLE_CLIENT_ID: {
		description:
			'OAuth client ID (`….apps.googleusercontent.com`) for "Mit Google anmelden" (#12). Without it (or the secret) the button is hidden.',
		schema: (value) => value?.trim() || undefined
	},
	GOOGLE_CLIENT_SECRET: {
		description: 'OAuth client secret (`GOCSPX-…`) belonging to GOOGLE_CLIENT_ID.',
		schema: (value) => value?.trim() || undefined
	},
	CHAT_BUCKET: {
		description:
			'PRIVATE storage bucket for chat images (#40), served only through signed URLs. Created by `pnpm storage:setup`. Defaults to `chat-images`.',
		schema: (value) => value || 'chat-images'
	}
});
