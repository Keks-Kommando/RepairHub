import { beforeEach, expect, it, vi } from 'vitest';
import type { RequestEvent } from '@sveltejs/kit';
import { RATE_LIMITS } from '#lib/rate-limit.ts';
import { db } from '#lib/server/db/index.ts';
import { rateLimit } from '#lib/server/db/schema.ts';
import {
	check,
	hit,
	limitUser,
	limitUserOrRespond,
	loginKey,
	pruneRateLimits,
	RateLimitError
} from '#lib/server/rate-limit.ts';
import { describeDb, resetDb } from '../../test/db.ts';

// The super admin is configured by env; here it is whoever has this email.
vi.mock('#lib/server/superadmin.ts', () => ({
	isSuperAdmin: (locals: App.Locals) => locals.user?.email === 'admin@example.invalid'
}));

beforeEach(resetDb);

const MINUTE = 60_000;
// Midnight UTC lies on a window boundary for every rule (all are whole minutes, hours or a day).
const t0 = new Date('2026-12-01T00:00:00Z');
const at = (ms: number) => new Date(t0.getTime() + ms);

function fakeEvent(user?: { id: string; email: string }, ip = '203.0.113.7') {
	const headers: Record<string, string> = {};
	const event = {
		locals: { user: user ?? null, session: null },
		request: new Request('http://localhost/', { headers: { 'x-forwarded-for': '198.51.100.1' } }),
		getClientAddress: () => ip,
		setHeaders: (h: Record<string, string>) => Object.assign(headers, h)
	} as unknown as RequestEvent;
	return { event, headers };
}

describeDb('hit', () => {
	it('allows exactly max attempts per window and then answers with the time left', async () => {
		const { max } = RATE_LIMITS.passwordReset; // 3 per hour
		for (let i = 0; i < max; i++) await hit('passwordReset', 'a@x', at(i * MINUTE));
		const err = await hit('passwordReset', 'a@x', at(20 * MINUTE)).catch((e) => e);
		expect(err).toBeInstanceOf(RateLimitError);
		expect(err.status).toBe(429);
		expect(err.retryAfterSeconds).toBe(40 * 60);
		expect(err.message).toContain('40 Minuten');
	});

	it('starts counting again in the next window, at the exact boundary', async () => {
		for (let i = 0; i < 3; i++) await hit('passwordReset', 'a@x', at(0));
		await expect(hit('passwordReset', 'a@x', at(60 * MINUTE - 1))).rejects.toThrow(RateLimitError);
		await expect(hit('passwordReset', 'a@x', at(60 * MINUTE))).resolves.toBeUndefined();
	});

	it('counts keys and limits separately', async () => {
		for (let i = 0; i < 3; i++) await hit('passwordReset', 'a@x', t0);
		await expect(hit('passwordReset', 'b@x', t0)).resolves.toBeUndefined();
		await expect(hit('verifyEmail', 'a@x', t0)).resolves.toBeUndefined();
	});

	it('counts parallel attempts correctly (no lost updates)', async () => {
		const { max } = RATE_LIMITS.message; // 30 per minute
		const results = await Promise.allSettled(
			Array.from({ length: max + 5 }, () => hit('message', 'user:1', t0))
		);
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(max);
		expect(results.filter((r) => r.status === 'rejected')).toHaveLength(5);
	});

	it('says at least one second right before the window ends', async () => {
		for (let i = 0; i < 3; i++) await hit('passwordReset', 'a@x', t0);
		const err = await hit('passwordReset', 'a@x', at(60 * MINUTE - 1)).catch((e) => e);
		expect(err.retryAfterSeconds).toBe(1);
	});
});

describeDb('check (failed logins)', () => {
	it('does not count by itself and blocks once max failures are recorded', async () => {
		const { max } = RATE_LIMITS.login;
		for (let i = 0; i < 10; i++) await check('login', 'ip:a@x', t0);
		for (let i = 0; i < max - 1; i++) await hit('login', 'ip:a@x', t0);
		await expect(check('login', 'ip:a@x', t0)).resolves.toBeUndefined();
		await hit('login', 'ip:a@x', t0);
		await expect(check('login', 'ip:a@x', t0)).rejects.toThrow(RateLimitError);
		// The next 15-minute window is free again.
		await expect(check('login', 'ip:a@x', at(15 * MINUTE))).resolves.toBeUndefined();
	});
});

describeDb('limitUser', () => {
	it('counts per user when logged in, per IP when logged out', async () => {
		const u1 = { id: 'u1', email: 'u1@example.invalid' };
		const u2 = { id: 'u2', email: 'u2@example.invalid' };
		for (let i = 0; i < 3; i++) await limitUser(fakeEvent(u1).event, 'export');
		await expect(limitUser(fakeEvent(u1).event, 'export')).rejects.toThrow(RateLimitError);
		// Same IP, other user: own counter.
		await expect(limitUser(fakeEvent(u2).event, 'export')).resolves.toBeUndefined();
		const keys = (await db.select().from(rateLimit)).map((r) => r.key).sort();
		expect(keys).toEqual(['export:user:u1', 'export:user:u2']);

		await limitUser(fakeEvent(undefined, '203.0.113.9').event, 'export');
		const ipRow = (await db.select().from(rateLimit)).find((r) => r.key.includes('ip:'));
		// Outside Vercel the x-forwarded-for header is not trusted.
		expect(ipRow?.key).toBe('export:ip:203.0.113.9');
	});

	it('never limits the super admin', async () => {
		const admin = { id: 'admin', email: 'admin@example.invalid' };
		for (let i = 0; i < 10; i++) await limitUser(fakeEvent(admin).event, 'export');
		expect(await db.select().from(rateLimit)).toHaveLength(0);
	});

	it('answers JSON endpoints with 429 and a Retry-After header', async () => {
		const u = { id: 'u1', email: 'u1@example.invalid' };
		for (let i = 0; i < 3; i++) await limitUserOrRespond(fakeEvent(u).event, 'export');
		const { event, headers } = fakeEvent(u);
		const err = await limitUserOrRespond(event, 'export').catch((e) => e);
		expect(err.status).toBe(429);
		expect(Number(headers['Retry-After'])).toBeGreaterThan(0);
	});
});

it('builds the login key from IP and the normalised email', () => {
	expect(loginKey(fakeEvent().event, '  Max@Example.DE ')).toBe('203.0.113.7:max@example.de');
});

describeDb('pruneRateLimits', () => {
	it('removes windows older than two days and keeps the rest', async () => {
		const now = new Date('2026-12-10T12:00:00Z');
		await hit('export', 'old', new Date(now.getTime() - 3 * 24 * 60 * MINUTE));
		await hit('export', 'recent', new Date(now.getTime() - 24 * 60 * MINUTE));
		await hit('message', 'now', now);
		expect(await pruneRateLimits(now)).toBe(1);
		const keys = (await db.select().from(rateLimit)).map((r) => r.key).sort();
		expect(keys).toEqual(['export:recent', 'message:now']);
	});
});
