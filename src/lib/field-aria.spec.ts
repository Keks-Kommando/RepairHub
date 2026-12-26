import { describe, expect, it } from 'vitest';
import { fieldAria } from './field-aria.ts';

describe('fieldAria', () => {
	it('marks a field with an error as invalid and links the error text', () => {
		expect(fieldAria('Zu kurz', 'f-title-error')).toEqual({
			'aria-invalid': 'true',
			'aria-describedby': 'f-title-error'
		});
	});
	it('sets nothing without an error', () => {
		for (const none of ['', undefined, null, false] as const) {
			expect(fieldAria(none, 'x')).toEqual({
				'aria-invalid': undefined,
				'aria-describedby': undefined
			});
		}
	});
});
