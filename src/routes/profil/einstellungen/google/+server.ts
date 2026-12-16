import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { auth } from '#lib/server/auth.ts';
import { google } from '#lib/server/app-origin.ts';
import { loginUrl } from '#lib/server/redirect.ts';

/**
 * #12 "Mit Google verbinden" for a logged-in user. Better Auth checks that the Google address
 * is the account's address and comes back to the settings (`?google=verbunden` or `?error=`).
 */
export const POST: RequestHandler = async (event) => {
	if (!event.locals.user) return redirect(303, loginUrl(event.url));
	if (!google.enabled) error(404, 'Nicht gefunden');
	const result = await auth.api.linkSocialAccount({
		body: {
			provider: 'google',
			callbackURL: '/profil/einstellungen?google=verbunden#google',
			errorCallbackURL: '/profil/einstellungen'
		},
		headers: event.request.headers
	});
	if (!result.url) error(500, 'Google-Verbindung konnte nicht starten');
	return new Response(null, { status: 303, headers: { location: result.url } });
};
