import { describe, expect, it } from 'vitest';
import { thumbPathOf, withThumbPaths } from './photo-paths.ts';

describe('thumbPathOf', () => {
	it('puts _thumb before the extension', () => {
		expect(thumbPathOf('u1/0b5c9d3e-1111-4222-8333-444455556666.webp')).toBe(
			'u1/0b5c9d3e-1111-4222-8333-444455556666_thumb.webp'
		);
		expect(thumbPathOf('u1/a.jpg')).toBe('u1/a_thumb.jpg');
	});
});

describe('withThumbPaths', () => {
	it('lists each photo followed by its thumbnail', () => {
		expect(withThumbPaths(['u/a.webp', 'u/b.jpg'])).toEqual([
			'u/a.webp',
			'u/a_thumb.webp',
			'u/b.jpg',
			'u/b_thumb.jpg'
		]);
	});
});
