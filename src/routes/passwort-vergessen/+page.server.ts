import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { auth } from '#lib/server/auth.ts';
import { mailConfigured } from '#lib/server/mail.ts';
import { hit, RateLimitError, requestIp } from '#lib/server/rate-limit.ts';

// #11 "Passwort vergessen". The answer is the same whether the address has an account or not.

export const load: PageServerLoad = (event) => {
	if (event.locals.user) return redirect(302, '/profil/einstellungen');
	return { mailConfigured };
};

const SENT =
	'Falls es ein Konto mit dieser E-Mail gibt, haben wir dir einen Link geschickt. Er gilt 1 Stunde. Schau auch im Spam-Ordner nach.';

export const actions: Actions = {
	default: async (event) => {
		const form = await event.request.formData();
		const email = (form.get('email')?.toString() ?? '').trim().toLowerCase();
		if (!z.email().safeParse(email).success) {
			return fail(400, { email, invalid: true, message: 'Bitte eine gültige E-Mail angeben.' });
		}
		if (!mailConfigured) {
			return fail(503, {
				email,
				message:
					'E-Mails sind gerade nicht eingerichtet. Bitte wende dich an den Admin, der dir ein temporäres Passwort geben kann.'
			});
		}
		try {
			await hit('passwordResetIp', `ip:${requestIp(event)}`);
			await hit('passwordReset', `email:${email}`);
		} catch (e) {
			if (e instanceof RateLimitError) return fail(429, { email, message: e.message });
			throw e;
		}
		try {
			await auth.api.requestPasswordReset({
				body: { email, redirectTo: '/passwort-zuruecksetzen' }
			});
		} catch (e) {
			// Never tell the user more than "sent", whatever went wrong.
			console.error('[#11] Passwort-Reset fehlgeschlagen', e instanceof Error ? e.message : e);
		}
		return { sent: SENT };
	}
};
