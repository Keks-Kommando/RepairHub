import { describe, expect, it } from 'vitest';
import { safeRedirectTarget } from './redirect.ts';

const target = (redirectTo: string) =>
	safeRedirectTarget(
		new URL(`https://app.example/anmelden?redirectTo=${encodeURIComponent(redirectTo)}`)
	);

describe('safeRedirectTarget', () => {
	it('keeps paths on this site, with query and hash', () => {
		expect(target('/anfragen/neu')).toBe('/anfragen/neu');
		expect(target('/anfragen?q=a#b')).toBe('/anfragen?q=a#b');
	});

	it('falls back for everything a browser reads as another site', () => {
		for (const bad of [
			'//evil.example',
			'/\\evil.example',
			'/\t/evil.example',
			'https://evil.example',
			''
		]) {
			expect(target(bad), JSON.stringify(bad)).toBe('/');
		}
	});
});
