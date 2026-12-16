// Which origin the app (and Better Auth) answers on, and whether Google sign-in (#12) is set up.
// Pure functions, so they are unit-tested; the server reads the environment and calls them.

/**
 * The app's own origin. On a Vercel preview, the branch URL (e.g.
 * `repair-hub-git-testing-….vercel.app`) instead of ORIGIN, which is the production address:
 * otherwise Better Auth's endpoints (OAuth callback) don't answer there and email links would
 * point to production. Production and local development keep ORIGIN.
 */
export function resolveAppOrigin(env: {
	origin: string | undefined;
	vercelEnv: string | undefined;
	branchUrl: string | undefined;
}): string | undefined {
	if (env.vercelEnv === 'preview' && env.branchUrl) {
		return new URL(`https://${env.branchUrl.replace(/^https?:\/\//, '')}`).origin;
	}
	return env.origin ? new URL(env.origin).origin : undefined;
}

/** Origins Better Auth accepts requests from: the app's own plus ORIGIN (deduplicated). */
export function trustedOriginsFor(appOrigin: string | undefined, origin: string | undefined) {
	const origins = [appOrigin, origin].filter((o): o is string => Boolean(o));
	return [...new Set(origins.map((o) => new URL(o).origin))];
}

export type GoogleSettings = { enabled: boolean; missing: string[] };

/** Google sign-in needs both values; empty or whitespace counts as missing. */
export function googleSettings(env: {
	clientId: string | undefined;
	clientSecret: string | undefined;
}): GoogleSettings {
	const missing = [
		!env.clientId?.trim() && 'GOOGLE_CLIENT_ID',
		!env.clientSecret?.trim() && 'GOOGLE_CLIENT_SECRET'
	].filter((x): x is string => Boolean(x));
	return { enabled: missing.length === 0, missing };
}

/** The redirect URI to enter in the Google Cloud Console for this origin. */
export function googleRedirectUri(origin: string): string {
	return `${new URL(origin).origin}/api/auth/callback/google`;
}

/** German text for the `error` Better Auth puts in the URL after a failed Google sign-in. */
export function googleErrorMessage(code: string | null): string | null {
	if (!code) return null;
	const normalized = code.toLowerCase().replaceAll(' ', '_');
	switch (normalized) {
		case 'account_not_linked':
			return 'Zu dieser E-Mail gibt es schon ein Konto mit Passwort. Melde dich damit an und verbinde Google danach unter Profil → Einstellungen.';
		case 'email_not_verified':
			return 'Deine E-Mail ist bei Google nicht bestätigt. Bitte melde dich mit E-Mail und Passwort an.';
		case 'email_does_not_match':
			return 'Das Google-Konto hat eine andere E-Mail als dein RepairHub-Konto. Verbinden geht nur mit derselben Adresse.';
		case 'account_already_linked_to_different_user':
			return 'Dieses Google-Konto ist schon mit einem anderen RepairHub-Konto verbunden.';
		case 'access_denied':
			return 'Die Anmeldung bei Google wurde abgebrochen.';
		case 'banned':
		case 'banned_user':
			return 'Dieses Konto wurde gesperrt.';
		default:
			return 'Die Anmeldung mit Google hat nicht geklappt. Bitte versuche es noch einmal.';
	}
}
