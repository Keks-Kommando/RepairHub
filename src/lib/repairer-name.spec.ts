import { describe, expect, it } from 'vitest';
import { repairerDisplayName } from './repairer-name.ts';

describe('repairerDisplayName', () => {
	it('uses the company name for business repairers', () => {
		expect(
			repairerDisplayName({
				kind: 'business',
				companyName: 'Maurer Elektro',
				name: 'Stefan Maurer'
			})
		).toBe('Maurer Elektro');
	});
	it('falls back to the personal name without a company name', () => {
		expect(repairerDisplayName({ kind: 'business', companyName: '  ', name: 'Stefan' })).toBe(
			'Stefan'
		);
		expect(repairerDisplayName({ kind: 'business', companyName: null, name: 'Stefan' })).toBe(
			'Stefan'
		);
	});
	it('ignores a company name on private repairers', () => {
		expect(repairerDisplayName({ kind: 'private', companyName: 'Alt GmbH', name: 'Anna' })).toBe(
			'Anna'
		);
	});
});
