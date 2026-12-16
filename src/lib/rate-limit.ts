// Rate limiting (#57): the pure part (rules, windows, client IP, message), so it can be tested
// without a database. The counters are in src/lib/server/rate-limit.ts.
import { isIP } from 'node:net';

export type RateLimitRule = { max: number; windowSeconds: number };

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** All limits in one place. Keys: see the `limit…` helpers in src/lib/server/rate-limit.ts. */
export const RATE_LIMITS = {
	/** Failed logins per IP + email. Only failures count. */
	login: { max: 5, windowSeconds: 15 * MINUTE },
	/** New accounts per IP. */
	signup: { max: 5, windowSeconds: HOUR },
	/** Password changes and resets per user (or IP when logged out). */
	password: { max: 5, windowSeconds: HOUR },
	/** Chat messages per user. */
	message: { max: 30, windowSeconds: MINUTE },
	/** New repair requests per user. */
	request: { max: 10, windowSeconds: 24 * HOUR },
	/** Quotes per user. */
	quote: { max: 30, windowSeconds: HOUR },
	/** Signed upload-URL requests per user (request photos, chat images). */
	upload: { max: 60, windowSeconds: HOUR },
	/** New conversations ("Frage stellen") per user. */
	conversation: { max: 20, windowSeconds: HOUR },
	/** Reviews per user (one per order anyway; this stops scripted bursts). */
	review: { max: 10, windowSeconds: HOUR },
	/** "Passwort vergessen" (#11): per email address and per IP, every request counts. */
	passwordReset: { max: 3, windowSeconds: HOUR },
	passwordResetIp: { max: 10, windowSeconds: HOUR },
	/** New confirmation links (#10) per user. */
	verifyEmail: { max: 3, windowSeconds: HOUR },
	/** Data exports (#16) per user. */
	export: { max: 3, windowSeconds: 24 * HOUR },
	/** Reports ("Melden", #52) per user. */
	report: { max: 10, windowSeconds: HOUR },
	/** Better Auth's own HTTP endpoints, which the app doesn't use itself: per IP, every call. */
	authApi: { max: 10, windowSeconds: 15 * MINUTE }
} satisfies Record<string, RateLimitRule>;

export type RateLimitName = keyof typeof RATE_LIMITS;

/** Start of the fixed window `now` falls into. Windows are aligned to the epoch. */
export function windowStart(now: Date, rule: RateLimitRule): Date {
	const size = rule.windowSeconds * 1000;
	return new Date(Math.floor(now.getTime() / size) * size);
}

/** Seconds until the current window ends, at least 1. */
export function secondsLeft(now: Date, rule: RateLimitRule): number {
	const end = windowStart(now, rule).getTime() + rule.windowSeconds * 1000;
	return Math.max(1, Math.ceil((end - now.getTime()) / 1000));
}

/** "Zu viele Versuche – bitte in X Minuten erneut versuchen" (hours beyond 90 minutes). */
export function rateLimitMessage(seconds: number): string {
	const minutes = Math.max(1, Math.ceil(seconds / 60));
	const wait =
		minutes > 90
			? `${Math.ceil(minutes / 60)} Stunden`
			: minutes === 1
				? '1 Minute'
				: `${minutes} Minuten`;
	return `Zu viele Versuche – bitte in ${wait} erneut versuchen.`;
}

/**
 * The client's IP. Behind Vercel, `x-forwarded-for` is set by Vercel's edge and its first entry
 * is the client; anything after it was added by proxies. Only trusted when `trustProxy` (on
 * Vercel), otherwise anyone could send the header and pick their own key. Invalid values fall
 * back to the socket address, then to "unknown" (one shared bucket, so limits still apply).
 * IPv6 addresses are cut to their /64 network: one connection usually owns the whole /64.
 */
export function clientIp(
	headers: Headers,
	socketAddress: () => string | undefined,
	trustProxy: boolean
): string {
	const candidates: (string | undefined)[] = [];
	if (trustProxy) {
		candidates.push(
			headers.get('x-forwarded-for')?.split(',')[0],
			headers.get('x-real-ip') ?? undefined
		);
	}
	try {
		candidates.push(socketAddress()?.split(',')[0]);
	} catch {
		// Not available (e.g. while prerendering).
	}
	for (const raw of candidates) {
		const ip = normalizeIp(raw?.trim() ?? '');
		if (ip) return ip;
	}
	return 'unknown';
}

function normalizeIp(value: string): string | null {
	const ip = value.replace(/^\[|\]$/g, '').replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1');
	const kind = isIP(ip);
	if (kind === 4) return ip;
	if (kind !== 6) return null;
	return `${expandIpv6(ip).slice(0, 4).join(':')}::/64`;
}

function expandIpv6(ip: string): string[] {
	const [head, tail = ''] = ip.split('::');
	const left = head ? head.split(':') : [];
	const right = ip.includes('::') && tail ? tail.split(':') : [];
	const fill = ip.includes('::') ? Array(8 - left.length - right.length).fill('0') : [];
	return [...left, ...fill, ...right].map((part) => part.toLowerCase().replace(/^0+(?=.)/, ''));
}
