import { fail, redirect } from '@sveltejs/kit';
import { APIError } from 'better-auth/api';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { fieldErrors } from '#lib/schemas/form.ts';
import { auth } from '#lib/server/auth.ts';
import { hit, RateLimitError, requestIp } from '#lib/server/rate-limit.ts';

// #11: the link from the email. Better Auth checks the token (1 hour, single use).

const schema = z
	.object({
		token: z.string().min(1),
		newPassword: z.string().min(8, 'Das Passwort muss mindestens 8 Zeichen haben').max(128),
		confirmPassword: z.string()
	})
	.refine((p) => p.newPassword === p.confirmPassword, {
		message: 'Die Passwörter stimmen nicht überein',
		path: ['confirmPassword']
	});

const INVALID =
	'Der Link ist ungültig, abgelaufen oder wurde schon benutzt. Fordere einfach einen neuen an.';

export const load: PageServerLoad = ({ url }) => {
	const token = url.searchParams.get('token') ?? '';
	// Better Auth's own redirect puts an error in the URL for a bad token.
	return { token, invalid: !token || url.searchParams.has('error') };
};

export const actions: Actions = {
	default: async (event) => {
		const parsed = schema.safeParse(Object.fromEntries(await event.request.formData()));
		if (!parsed.success) {
			return fail(400, { errors: fieldErrors(parsed.error) as Record<string, string> });
		}
		try {
			await hit('passwordResetIp', `ip:${requestIp(event)}`);
		} catch (e) {
			if (e instanceof RateLimitError) return fail(429, { errors: { newPassword: e.message } });
			throw e;
		}
		try {
			await auth.api.resetPassword({
				body: { token: parsed.data.token, newPassword: parsed.data.newPassword }
			});
		} catch (e) {
			if (e instanceof APIError) return fail(400, { invalid: INVALID });
			throw e;
		}
		return redirect(303, '/anmelden?zurueckgesetzt=1');
	}
};
