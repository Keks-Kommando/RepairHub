import { describe, expect, it } from 'vitest';
import { clientIp, RATE_LIMITS, rateLimitMessage, secondsLeft, windowStart } from './rate-limit.ts';

const at = (iso: string) => new Date(iso);
const headers = (h: Record<string, string>) => new Headers(h);
const socket = (ip?: string) => () => ip;

describe('fixed windows', () => {
	it('puts times of the same window together and starts a new one after it', () => {
		const rule = RATE_LIMITS.login; // 15 minutes
		expect(windowStart(at('2026-12-15T10:00:00Z'), rule)).toEqual(at('2026-12-15T10:00:00Z'));
		expect(windowStart(at('2026-12-15T10:14:59Z'), rule)).toEqual(at('2026-12-15T10:00:00Z'));
		expect(windowStart(at('2026-12-15T10:15:00Z'), rule)).toEqual(at('2026-12-15T10:15:00Z'));
	});

	it('counts the seconds until the window ends', () => {
		expect(secondsLeft(at('2026-12-15T10:00:00Z'), RATE_LIMITS.login)).toBe(900);
		expect(secondsLeft(at('2026-12-15T10:14:59.500Z'), RATE_LIMITS.login)).toBe(1);
		expect(secondsLeft(at('2026-12-15T10:00:30Z'), RATE_LIMITS.message)).toBe(30);
	});

	it('has the agreed limits', () => {
		expect(RATE_LIMITS.login).toEqual({ max: 5, windowSeconds: 900 });
		expect(RATE_LIMITS.signup).toEqual({ max: 5, windowSeconds: 3600 });
		expect(RATE_LIMITS.password).toEqual({ max: 5, windowSeconds: 3600 });
		expect(RATE_LIMITS.message).toEqual({ max: 30, windowSeconds: 60 });
		expect(RATE_LIMITS.request).toEqual({ max: 10, windowSeconds: 86400 });
		expect(RATE_LIMITS.quote).toEqual({ max: 30, windowSeconds: 3600 });
		expect(RATE_LIMITS.upload).toEqual({ max: 60, windowSeconds: 3600 });
		expect(RATE_LIMITS.conversation).toEqual({ max: 20, windowSeconds: 3600 });
		expect(RATE_LIMITS.review).toEqual({ max: 10, windowSeconds: 3600 });
		expect(RATE_LIMITS.report).toEqual({ max: 10, windowSeconds: 3600 });
		expect(RATE_LIMITS.export).toEqual({ max: 3, windowSeconds: 86400 });
		expect(RATE_LIMITS.passwordReset).toEqual({ max: 3, windowSeconds: 3600 });
		expect(RATE_LIMITS.verifyEmail).toEqual({ max: 3, windowSeconds: 3600 });
	});
});

describe('message', () => {
	it('says how long to wait, rounded up', () => {
		expect(rateLimitMessage(1)).toBe('Zu viele Versuche – bitte in 1 Minute erneut versuchen.');
		expect(rateLimitMessage(61)).toBe('Zu viele Versuche – bitte in 2 Minuten erneut versuchen.');
		expect(rateLimitMessage(900)).toBe('Zu viele Versuche – bitte in 15 Minuten erneut versuchen.');
		expect(rateLimitMessage(5 * 3600)).toBe(
			'Zu viele Versuche – bitte in 5 Stunden erneut versuchen.'
		);
	});
});

describe('client IP', () => {
	it('takes the first x-forwarded-for hop behind Vercel', () => {
		const h = headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1, 10.0.0.2' });
		expect(clientIp(h, socket('10.0.0.9'), true)).toBe('203.0.113.7');
	});

	it('ignores the header when the proxy is not trusted', () => {
		const h = headers({ 'x-forwarded-for': '203.0.113.7' });
		expect(clientIp(h, socket('198.51.100.4'), false)).toBe('198.51.100.4');
	});

	it('falls back on garbage: x-real-ip, then the socket, then one shared bucket', () => {
		const junk = { 'x-forwarded-for': 'not-an-ip, 1.2.3.4' };
		expect(clientIp(headers({ ...junk, 'x-real-ip': '192.0.2.1' }), socket(), true)).toBe(
			'192.0.2.1'
		);
		expect(clientIp(headers(junk), socket('198.51.100.4'), true)).toBe('198.51.100.4');
		expect(
			clientIp(
				headers(junk),
				() => {
					throw new Error('no address');
				},
				true
			)
		).toBe('unknown');
	});

	it('groups IPv6 by /64 and unwraps IPv4-mapped addresses', () => {
		const a = clientIp(headers({ 'x-forwarded-for': '2001:db8:aa:bb:1::5' }), socket(), true);
		const b = clientIp(
			headers({ 'x-forwarded-for': '2001:0db8:00aa:00bb:ffff::9' }),
			socket(),
			true
		);
		expect(a).toBe('2001:db8:aa:bb::/64');
		expect(b).toBe(a);
		expect(clientIp(headers({}), socket('::1'), false)).toBe('0:0:0:0::/64');
		expect(clientIp(headers({}), socket('::ffff:192.0.2.9'), false)).toBe('192.0.2.9');
	});
});
