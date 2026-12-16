import { BETTER_AUTH_SECRET } from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { APIError } from 'better-auth/api';
import { getRequestEvent } from '$app/server';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/auth.schema.ts';
import { impersonation } from '#lib/server/impersonation.ts';
import { StatusDomainError } from '#lib/server/errors.ts';
import { appOrigin, googleCredentials, trustedOrigins } from '#lib/server/app-origin.ts';
import { passwordResetEmail, verifyEmailEmail } from '#lib/server/account-emails.ts';
import { mailConfigured, sendMailNow } from '#lib/server/mail.ts';

/** A reset link (#11) works this long, and only once (Better Auth deletes the token). */
export const RESET_LINK_SECONDS = 60 * 60;
/** A confirmation link (#10) works for a day; a new one can be requested any time. */
export const VERIFY_LINK_SECONDS = 24 * 60 * 60;

/**
 * #10: whether this user must confirm their email before posting, quoting or messaging. Only
 * while emails can be sent, and only for accounts created since then.
 */
export function needsEmailVerification(
	u: { emailVerified: boolean; verificationRequired?: boolean | null } | null | undefined
) {
	return Boolean(mailConfigured && u?.verificationRequired && !u.emailVerified);
}

/** Throws (403) for actions that need a confirmed email; the actions turn it into a message. */
export function requireVerifiedEmail(u: Parameters<typeof needsEmailVerification>[0]) {
	if (needsEmailVerification(u)) {
		throw new StatusDomainError(
			403,
			'Bitte bestätige zuerst deine E-Mail-Adresse – den Link findest du in deinem Postfach (oder fordere oben einen neuen an).'
		);
	}
}

export const auth = betterAuth({
	// On a Vercel preview its branch URL, so the OAuth callback (#12) answers there too.
	baseURL: appOrigin,
	trustedOrigins,
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'pg' }),
	emailAndPassword: {
		enabled: true,
		// #11: our own page takes the token (/passwort-zuruecksetzen), not Better Auth's endpoint.
		resetPasswordTokenExpiresIn: RESET_LINK_SECONDS,
		revokeSessionsOnPasswordReset: true,
		async sendResetPassword({ user: u, token }) {
			await sendMailNow({
				to: u.email,
				userId: u.id,
				kind: 'password_reset',
				sensitive: true,
				email: passwordResetEmail(u.name, token)
			});
		},
		// A temporary password from the super admin is replaced by the new one.
		async onPasswordReset({ user: u }) {
			await db.update(user).set({ mustChangePassword: false }).where(eq(user.id, u.id));
		}
	},
	user: {
		// Profile fields (Technical.md 6.1). `input: false`: only our own validated actions write them,
		// not Better Auth's public sign-up / update-user endpoints.
		additionalFields: {
			bio: { type: 'string', required: false, input: false },
			plz: { type: 'string', required: false, input: false },
			city: { type: 'string', required: false, input: false },
			notificationPrefs: { type: 'json', required: false, input: false },
			// Set only from the admin area (Technical.md 3.13).
			isAdmin: { type: 'boolean', required: true, defaultValue: false, input: false },
			bannedAt: { type: 'date', required: false, input: false },
			// Super admin tools (#64), see hooks.server.ts and admin-super.ts.
			isSuperAdmin: { type: 'boolean', required: true, defaultValue: false, input: false },
			mustChangePassword: { type: 'boolean', required: true, defaultValue: false, input: false },
			isTest: { type: 'boolean', required: true, defaultValue: false, input: false },
			deletedAt: { type: 'date', required: false, input: false },
			// #10, see needsEmailVerification.
			verificationRequired: { type: 'boolean', required: true, defaultValue: false, input: false }
		},
		// Unverified emails can be changed directly. Once email verification exists, verified
		// users will need a confirmation email instead.
		changeEmail: { enabled: true, updateEmailWithoutVerification: true }
	},
	// #10: a confirmation link on sign-up, only while emails can be sent.
	emailVerification: {
		sendOnSignUp: mailConfigured,
		expiresIn: VERIFY_LINK_SECONDS,
		async sendVerificationEmail({ user: u, token }) {
			await sendMailNow({
				to: u.email,
				userId: u.id,
				kind: 'verify_email',
				sensitive: true,
				email: verifyEmailEmail(u.name, token)
			});
		}
	},
	// #12: "Mit Google anmelden", only when GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
	socialProviders: googleCredentials
		? { google: { ...googleCredentials, prompt: 'select_account' } }
		: {},
	account: {
		accountLinking: {
			enabled: true,
			// Signing in with Google links to an existing account with the same address only when
			// Google says the address is verified AND the local account's email is verified (Better
			// Auth's default). Otherwise someone who registered a stranger's address with a
			// password would get into the account the moment its owner uses Google. Unverified
			// accounts link from the settings instead, after logging in with the password.
			requireLocalEmailVerified: true
		}
	},
	databaseHooks: {
		user: {
			create: {
				// Only accounts created while emails work must confirm theirs.
				async before(data) {
					return { data: { ...data, verificationRequired: mailConfigured } };
				}
			}
		},
		session: {
			create: {
				// Banned users can't log in. Their existing sessions are deleted when they are banned.
				async before(session) {
					const [row] = await db
						.select({ bannedAt: user.bannedAt, deletedAt: user.deletedAt })
						.from(user)
						.where(eq(user.id, session.userId));
					if (row?.deletedAt) {
						throw APIError.from('FORBIDDEN', {
							message: 'Dieses Konto wurde gelöscht.',
							code: 'DELETED_USER'
						});
					}
					if (row?.bannedAt) {
						throw APIError.from('FORBIDDEN', {
							message: 'Dieses Konto wurde gesperrt.',
							code: 'BANNED_USER'
						});
					}
				}
			}
		}
	},
	plugins: [
		impersonation(),
		sveltekitCookies(getRequestEvent) // make sure this is the last plugin in the array
	]
});
