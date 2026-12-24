import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '#lib/server/auth.ts';
import { check, hit, loginKey, RateLimitError } from '#lib/server/rate-limit.ts';
import { safeRedirectTarget } from '#lib/server/redirect.ts';
import { google } from '#lib/server/app-origin.ts';
import { googleErrorMessage } from '#lib/auth-config.ts';

export const load: PageServerLoad = (event) => {
	if (event.locals.user) return redirect(302, safeRedirectTarget(event.url));
	return {
		googleEnabled: google.enabled,
		googleError: googleErrorMessage(event.url.searchParams.get('error'))
	};
};

export const actions: Actions = {
	default: async (event) => {
		const formData = await event.request.formData();
		const email = formData.get('email')?.toString() ?? '';
		const password = formData.get('password')?.toString() ?? '';

		// #57: 5 failed attempts per IP + email, then a pause. Only failures are counted.
		const key = loginKey(event, email);
		try {
			await check('login', key);
		} catch (e) {
			if (e instanceof RateLimitError) return fail(429, { email, message: e.message });
			throw e;
		}

		try {
			await auth.api.signInEmail({ body: { email, password } });
		} catch (error) {
			if (error instanceof APIError && error.body?.code === 'BANNED_USER') {
				return fail(403, { email, message: 'Dieses Konto wurde gesperrt.' });
			}
			if (error instanceof APIError) {
				await hit('login', key).catch(() => {});
				return fail(400, { email, invalid: true, message: 'E-Mail oder Passwort ist falsch.' });
			}
			return fail(500, { email, message: 'Unerwarteter Fehler. Bitte später erneut versuchen.' });
		}

		return redirect(302, safeRedirectTarget(event.url));
	}
};
