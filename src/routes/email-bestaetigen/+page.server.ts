import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import type { Actions, PageServerLoad } from './$types';
import { auth, needsEmailVerification } from '#lib/server/auth.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { limitUser, RateLimitError } from '#lib/server/rate-limit.ts';

// #10: the link from the confirmation email, and "Link erneut senden".

export const load: PageServerLoad = async ({ url, locals }) => {
	const token = url.searchParams.get('token');
	if (!token) return { state: 'missing' as const };
	try {
		await auth.api.verifyEmail({ query: { token } });
		return { state: 'verified' as const };
	} catch (e) {
		if (!(e instanceof APIError)) throw e;
		// Opened again after it worked: nothing is wrong.
		const done = locals.user && !needsEmailVerification(locals.user) && locals.user.emailVerified;
		return { state: done ? ('verified' as const) : ('invalid' as const) };
	}
};

export const actions: Actions = {
	resend: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		if (!needsEmailVerification(user)) return { resent: 'Deine E-Mail ist schon bestätigt.' };
		try {
			await limitUser(event, 'verifyEmail');
		} catch (e) {
			if (e instanceof RateLimitError) return fail(429, { resendError: e.message });
			throw e;
		}
		try {
			await auth.api.sendVerificationEmail({ body: { email: user.email } });
		} catch (e) {
			console.error('[#10] Bestätigungslink fehlgeschlagen', e instanceof Error ? e.message : e);
			return fail(500, { resendError: 'Das hat nicht geklappt. Bitte später noch einmal.' });
		}
		return { resent: `Neuer Link an ${user.email} geschickt. Er gilt 24 Stunden.` };
	}
};
