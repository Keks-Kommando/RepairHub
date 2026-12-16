// The app's own origin and Google sign-in settings (#12), read once from the environment.
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ORIGIN } from '$app/env/private';
import {
	googleRedirectUri,
	googleSettings,
	resolveAppOrigin,
	trustedOriginsFor
} from '#lib/auth-config.ts';

/** ORIGIN, or on a Vercel preview its branch URL (Vercel system variables). */
export const appOrigin = resolveAppOrigin({
	origin: ORIGIN,
	vercelEnv: process.env.VERCEL_ENV,
	branchUrl: process.env.VERCEL_BRANCH_URL
});

export const trustedOrigins = trustedOriginsFor(appOrigin, ORIGIN);

export const google = googleSettings({
	clientId: GOOGLE_CLIENT_ID,
	clientSecret: GOOGLE_CLIENT_SECRET
});

export const googleCredentials = google.enabled
	? { clientId: GOOGLE_CLIENT_ID!.trim(), clientSecret: GOOGLE_CLIENT_SECRET!.trim() }
	: null;

/** Redirect URIs for the Google Cloud Console: this server's, production's and the preview's. */
export function googleRedirectUris() {
	const known = [
		appOrigin,
		ORIGIN,
		'https://repair-hub-eight.vercel.app',
		'https://repair-hub-git-testing-keks-kommando.vercel.app'
	];
	return [...new Set(known.filter((o): o is string => Boolean(o)).map(googleRedirectUri))];
}
