import { describe, expect, it } from 'vitest';
import {
	googleErrorMessage,
	googleRedirectUri,
	googleSettings,
	resolveAppOrigin,
	trustedOriginsFor
} from './auth-config.ts';

const prod = 'https://repair-hub-eight.vercel.app';
const branch = 'repair-hub-git-testing-keks-kommando.vercel.app';

describe('resolveAppOrigin', () => {
	it('keeps ORIGIN in production and locally', () => {
		expect(resolveAppOrigin({ origin: prod, vercelEnv: 'production', branchUrl: branch })).toBe(
			prod
		);
		expect(
			resolveAppOrigin({
				origin: 'http://localhost:5173/',
				vercelEnv: undefined,
				branchUrl: undefined
			})
		).toBe('http://localhost:5173');
	});

	it('uses the branch URL on a preview', () => {
		expect(resolveAppOrigin({ origin: prod, vercelEnv: 'preview', branchUrl: branch })).toBe(
			`https://${branch}`
		);
		expect(
			resolveAppOrigin({ origin: prod, vercelEnv: 'preview', branchUrl: `https://${branch}` })
		).toBe(`https://${branch}`);
	});

	it('falls back to ORIGIN on a preview without branch URL', () => {
		expect(resolveAppOrigin({ origin: prod, vercelEnv: 'preview', branchUrl: '' })).toBe(prod);
		expect(
			resolveAppOrigin({ origin: undefined, vercelEnv: undefined, branchUrl: undefined })
		).toBe(undefined);
	});
});

describe('trustedOriginsFor', () => {
	it('lists both origins once', () => {
		expect(trustedOriginsFor(`https://${branch}`, prod)).toEqual([`https://${branch}`, prod]);
		expect(trustedOriginsFor(prod, `${prod}/`)).toEqual([prod]);
		expect(trustedOriginsFor(undefined, undefined)).toEqual([]);
	});
});

describe('googleSettings', () => {
	it('is enabled only with both values', () => {
		expect(
			googleSettings({ clientId: 'id.apps.googleusercontent.com', clientSecret: 'GOCSPX-x' })
		).toEqual({ enabled: true, missing: [] });
		expect(googleSettings({ clientId: 'id', clientSecret: undefined })).toEqual({
			enabled: false,
			missing: ['GOOGLE_CLIENT_SECRET']
		});
		expect(googleSettings({ clientId: '  ', clientSecret: '' })).toEqual({
			enabled: false,
			missing: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']
		});
	});
});

describe('googleRedirectUri', () => {
	it('is the Better Auth callback on the origin', () => {
		expect(googleRedirectUri(`${prod}/`)).toBe(`${prod}/api/auth/callback/google`);
		expect(googleRedirectUri(`https://${branch}`)).toBe(
			`https://${branch}/api/auth/callback/google`
		);
	});
});

describe('googleErrorMessage', () => {
	it('explains the known cases and has a fallback', () => {
		expect(googleErrorMessage(null)).toBeNull();
		expect(googleErrorMessage('account not linked')).toContain('Einstellungen');
		expect(googleErrorMessage('account_not_linked')).toContain('Einstellungen');
		expect(googleErrorMessage('access_denied')).toContain('abgebrochen');
		expect(googleErrorMessage('something_new')).toContain('nicht geklappt');
	});
});
