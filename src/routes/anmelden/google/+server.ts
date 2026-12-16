import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { auth } from '#lib/server/auth.ts';
import { google } from '#lib/server/app-origin.ts';
import { hit, RateLimitError, requestIp } from '#lib/server/rate-limit.ts';
import { safeRedirectTarget } from '#lib/server/redirect.ts';

/**
 * "Mit Google anmelden" (#12): starts Better Auth's Google flow and sends the browser to
 * Google. Google comes back to /api/auth/callback/google; Better Auth then logs in (or creates
 * the account) and goes on to `callbackURL`, `/willkommen` for new accounts, or back to
 * /anmelden with `?error=…`.
 */
export const POST: RequestHandler = async (event) => {
	if (!google.enabled) error(404, 'Nicht gefunden');
	try {
		await hit('authApi', `ip:${requestIp(event)}`);
	} catch (e) {
		if (e instanceof RateLimitError) error(429, e.message);
		throw e;
	}
	const target = safeRedirectTarget(event.url);
	const result = await auth.api.signInSocial({
		body: {
			provider: 'google',
			callbackURL: target,
			newUserCallbackURL: `/willkommen?redirectTo=${encodeURIComponent(target)}`,
			errorCallbackURL: '/anmelden'
		},
		headers: event.request.headers
	});
	if (!result.url) error(500, 'Google-Anmeldung konnte nicht starten');
	// An external redirect: SvelteKit's redirect() only allows the own origin.
	return new Response(null, { status: 303, headers: { location: result.url } });
};
