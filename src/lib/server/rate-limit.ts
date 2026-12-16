// Rate limiting (#57) with counters in Postgres (fixed windows, see RATE_LIMITS). Every call is
// one atomic upsert, so parallel requests on different Vercel instances count correctly.
import { error, type RequestEvent } from '@sveltejs/kit';
import { and, eq, lt, sql } from 'drizzle-orm';
import {
	clientIp,
	RATE_LIMITS,
	rateLimitMessage,
	secondsLeft,
	windowStart,
	type RateLimitName
} from '#lib/rate-limit.ts';
import { db } from '#lib/server/db/index.ts';
import { rateLimit } from '#lib/server/db/schema.ts';
import { StatusDomainError } from '#lib/server/errors.ts';
import { isSuperAdmin } from '#lib/server/superadmin.ts';

/** Too many attempts. Form actions turn it into a 429 with the message (failOnDomainError). */
export class RateLimitError extends StatusDomainError {
	constructor(readonly retryAfterSeconds: number) {
		super(429, rateLimitMessage(retryAfterSeconds));
	}
}

// Vercel sets VERCEL=1 in its functions; only there is x-forwarded-for trustworthy.
const trustProxy = Boolean(process.env.VERCEL);

export function requestIp(event: RequestEvent): string {
	return clientIp(event.request.headers, () => event.getClientAddress(), trustProxy);
}

const fullKey = (name: RateLimitName, key: string) => `${name}:${key}`;

/** Counts one attempt and throws RateLimitError once the window's limit is exceeded. */
export async function hit(name: RateLimitName, key: string, now = new Date()): Promise<void> {
	const rule = RATE_LIMITS[name];
	const [row] = await db
		.insert(rateLimit)
		.values({ key: fullKey(name, key), windowStart: windowStart(now, rule), count: 1 })
		.onConflictDoUpdate({
			target: [rateLimit.key, rateLimit.windowStart],
			set: { count: sql`${rateLimit.count} + 1` }
		})
		.returning({ count: rateLimit.count });
	if (row.count > rule.max) throw new RateLimitError(secondsLeft(now, rule));
}

/** Throws RateLimitError if the limit is already used up, without counting (failed logins). */
export async function check(name: RateLimitName, key: string, now = new Date()): Promise<void> {
	const rule = RATE_LIMITS[name];
	const [row] = await db
		.select({ count: rateLimit.count })
		.from(rateLimit)
		.where(
			and(eq(rateLimit.key, fullKey(name, key)), eq(rateLimit.windowStart, windowStart(now, rule)))
		);
	if ((row?.count ?? 0) >= rule.max) throw new RateLimitError(secondsLeft(now, rule));
}

/**
 * Limit for a logged-in action: per user id (per IP when logged out). The super admin is
 * exempt, also so that they can test and clean up in bulk.
 */
export async function limitUser(event: RequestEvent, name: RateLimitName): Promise<void> {
	if (isSuperAdmin(event.locals)) return;
	await hit(name, event.locals.user ? `user:${event.locals.user.id}` : `ip:${requestIp(event)}`);
}

/** Same for JSON endpoints: answers 429 with the message and a Retry-After header. */
export async function limitUserOrRespond(event: RequestEvent, name: RateLimitName) {
	try {
		await limitUser(event, name);
	} catch (e) {
		if (e instanceof RateLimitError) {
			event.setHeaders({ 'Retry-After': String(e.retryAfterSeconds) });
			error(429, e.message);
		}
		throw e;
	}
}

/** Key for failed logins: IP plus the (normalised) email. */
export const loginKey = (event: RequestEvent, email: string) =>
	`${requestIp(event)}:${email.trim().toLowerCase()}`;

/** Removes finished windows (longest window: one day). Run by the daily maintenance. */
export async function pruneRateLimits(now = new Date()): Promise<number> {
	const removed = await db
		.delete(rateLimit)
		.where(lt(rateLimit.windowStart, new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)))
		.returning({ key: rateLimit.key });
	return removed.length;
}
