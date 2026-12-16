import { error, fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { emailNotificationTypes, type NotificationPrefs } from '#lib/notifications.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { changeEmailSchema, changePasswordSchema } from '#lib/schemas/profile.ts';
import { auth } from '#lib/server/auth.ts';
import { getOwnProfile, updateNotificationPrefs } from '#lib/server/profiles.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { limitUser, RateLimitError } from '#lib/server/rate-limit.ts';
import { DELETE_WORD, isDeleteConfirmed } from '#lib/account.ts';
import { deleteOwnAccount, openOrdersOf } from '#lib/server/account.ts';
import { DomainError } from '#lib/server/errors.ts';
import { onAccountDeleted } from '#lib/server/mail-hooks.ts';
import { isSuperAdmin } from '#lib/server/superadmin.ts';
import { google } from '#lib/server/app-origin.ts';
import { googleErrorMessage } from '#lib/auth-config.ts';
import { getLoginMethods, unlinkGoogle } from '#lib/server/account.ts';
import { z } from 'zod';

const setPasswordSchema = z
	.object({
		newPassword: z.string().min(8, 'Das Passwort muss mindestens 8 Zeichen haben').max(128),
		confirmPassword: z.string()
	})
	.refine((p) => p.newPassword === p.confirmPassword, {
		message: 'Die Passwörter stimmen nicht überein',
		path: ['confirmPassword']
	});

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const profile = await getOwnProfile(user.id);
	if (!profile) error(404, 'Nicht gefunden');
	return {
		email: profile.email,
		notificationPrefs: profile.notificationPrefs,
		// #16: orders that block deleting the account.
		openOrders: await openOrdersOf(user.id),
		canDelete: !isSuperAdmin(event.locals),
		// #12
		...(await getLoginMethods(user.id)),
		googleEnabled: google.enabled,
		googleNote: event.url.searchParams.has('google')
			? { ok: true, text: 'Google ist jetzt verbunden.' }
			: event.url.searchParams.get('error')
				? { ok: false, text: googleErrorMessage(event.url.searchParams.get('error'))! }
				: null
	};
};

function authErrorMessage(e: unknown): string {
	if (e instanceof APIError && e.body?.code === 'INVALID_PASSWORD') {
		return 'Das aktuelle Passwort ist falsch.';
	}
	throw e;
}

export const actions: Actions = {
	/** #12: Google-only accounts get a password (needed to unlink Google, change email, delete). */
	setPassword: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const parsed = setPasswordSchema.safeParse(Object.fromEntries(await event.request.formData()));
		if (!parsed.success) {
			return fail(400, { form: 'setPassword', errors: fieldErrors(parsed.error) });
		}
		try {
			await limitUser(event, 'password');
			await auth.api.setPassword({
				body: { newPassword: parsed.data.newPassword },
				headers: event.request.headers
			});
		} catch (e) {
			if (e instanceof RateLimitError) {
				return fail(429, { form: 'setPassword', errors: { newPassword: e.message } });
			}
			if (e instanceof APIError) {
				return fail(400, {
					form: 'setPassword',
					errors: { newPassword: 'Für dieses Konto gibt es schon ein Passwort.' }
				});
			}
			throw e;
		}
		return { form: 'setPassword', saved: 'setPassword' };
	},

	/** #12: only with a password, so the account stays reachable. */
	unlinkGoogle: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		try {
			await unlinkGoogle(user.id);
		} catch (e) {
			if (e instanceof DomainError) return fail(409, { form: 'google', message: e.message });
			throw e;
		}
		return { form: 'google', saved: 'google' };
	},

	/** #16: delete the own account (anonymised), after password and typing LÖSCHEN. */
	deleteAccount: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		if (isSuperAdmin(event.locals) || event.locals.impersonator) {
			return fail(403, {
				form: 'delete',
				message: 'Dieses Konto kann hier nicht gelöscht werden.'
			});
		}
		const form = await event.request.formData();
		const password = form.get('password')?.toString() ?? '';
		if (!isDeleteConfirmed(form.get('confirm')?.toString())) {
			return fail(400, { form: 'delete', message: `Bitte tippe ${DELETE_WORD} zur Bestätigung.` });
		}
		try {
			await limitUser(event, 'password');
			await auth.api.verifyPassword({ body: { password }, headers: event.request.headers });
		} catch (e) {
			if (e instanceof RateLimitError) return fail(429, { form: 'delete', message: e.message });
			if (e instanceof APIError) {
				return fail(400, { form: 'delete', message: 'Das Passwort ist falsch.' });
			}
			throw e;
		}

		const contact = { email: user.email, name: user.name };
		try {
			await deleteOwnAccount(user.id);
		} catch (e) {
			if (e instanceof DomainError) return fail(409, { form: 'delete', message: e.message });
			throw e;
		}
		await onAccountDeleted(contact);
		// The sessions are gone; drop the cookies too.
		for (const { name } of event.cookies.getAll()) {
			if (name.includes('better-auth')) event.cookies.delete(name, { path: '/' });
		}
		return redirect(303, '/auf-wiedersehen');
	},

	email: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = Object.fromEntries(await event.request.formData());
		const parsed = changeEmailSchema.safeParse(formData);
		const email = String(formData.email ?? '');
		if (!parsed.success) {
			return fail(400, { form: 'email', email, errors: fieldErrors(parsed.error) });
		}
		if (parsed.data.email.toLowerCase() === user.email) {
			return fail(400, { form: 'email', email, errors: { email: 'Das ist schon deine E-Mail.' } });
		}

		const headers = event.request.headers;
		try {
			await limitUser(event, 'password');
			await auth.api.verifyPassword({ body: { password: parsed.data.currentPassword }, headers });
			await auth.api.changeEmail({ body: { newEmail: parsed.data.email }, headers });
		} catch (e) {
			const status = e instanceof RateLimitError ? 429 : 400;
			const message = e instanceof RateLimitError ? e.message : authErrorMessage(e);
			return fail(status, { form: 'email', email, errors: { currentPassword: message } });
		}

		// Better Auth answers "ok" without changing anything when the address is taken (so it can't
		// be used to probe for accounts). Sign-up already tells, so we can tell here too.
		const updated = await getOwnProfile(user.id);
		if (updated?.email !== parsed.data.email.toLowerCase()) {
			return fail(400, {
				form: 'email',
				email,
				errors: { email: 'Mit dieser E-Mail gibt es bereits ein Konto.' }
			});
		}
		return { saved: 'email' as const };
	},

	password: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = Object.fromEntries(await event.request.formData());
		const parsed = changePasswordSchema.safeParse(formData);
		if (!parsed.success) {
			return fail(400, { form: 'password', errors: fieldErrors(parsed.error) });
		}

		try {
			await limitUser(event, 'password');
			await auth.api.changePassword({
				body: {
					currentPassword: parsed.data.currentPassword,
					newPassword: parsed.data.newPassword,
					revokeOtherSessions: true
				},
				headers: event.request.headers
			});
		} catch (e) {
			const status = e instanceof RateLimitError ? 429 : 400;
			const message = e instanceof RateLimitError ? e.message : authErrorMessage(e);
			return fail(status, { form: 'password', errors: { currentPassword: message } });
		}
		return { saved: 'password' as const };
	},

	notifications: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const prefs = Object.fromEntries(
			emailNotificationTypes.map((type) => [type, formData.has(type)])
		) as NotificationPrefs;
		await updateNotificationPrefs(user.id, prefs);
		return { saved: 'notifications' as const };
	}
};
