import { describe, expect, it } from 'vitest';
import { DELETE_WORD, isDeleteConfirmed } from './account.ts';

describe('isDeleteConfirmed', () => {
	it('accepts the exact word, also with spaces around it', () => {
		expect(isDeleteConfirmed(DELETE_WORD)).toBe(true);
		expect(isDeleteConfirmed('  LÖSCHEN ')).toBe(true);
	});

	it('refuses anything else', () => {
		for (const typed of ['', null, undefined, 'löschen', 'LOESCHEN', 'LÖSCHEN!', 'LÖ SCHEN']) {
			expect(isDeleteConfirmed(typed)).toBe(false);
		}
	});
});
