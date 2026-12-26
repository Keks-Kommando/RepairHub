import { describe, expect, it } from 'vitest';
import { photoSizeValue, readPhotoSizes, sizeAttrs, sizesOf } from './photo-sizes.ts';

describe('photo sizes (layout hint for <img>)', () => {
	const path = 'user_1/3f0c1a52-1111-4a4a-8888-123456789abc.webp';

	it('reads back what the browser writes', () => {
		const value = photoSizeValue(path, { width: 1600, height: 1200 });
		expect(value).toBe(`${path}=1600x1200`);
		expect(readPhotoSizes([value])).toEqual(new Map([[path, { width: 1600, height: 1200 }]]));
	});

	it('skips anything malformed or out of range instead of failing', () => {
		const odd = [
			'1600x1200',
			`=${'1x1'}`,
			`${path}=`,
			`${path}=0x10`,
			`${path}=10x0`,
			`${path}=10001x10`,
			`${path}=12.5x10`,
			`${path}=-1x10`,
			`${path}=10x10x10`,
			`${path}=abc`
		];
		expect(readPhotoSizes(odd).size).toBe(0);
		expect(readPhotoSizes()).toEqual(new Map());
	});

	it('only sets width and height when both are known', () => {
		expect(sizeAttrs({ width: 800, height: 600 })).toEqual({ width: 800, height: 600 });
		expect(sizeAttrs({ width: null, height: null })).toEqual({});
		expect(sizeAttrs({ width: 800, height: null })).toEqual({});
	});

	it('keeps the stored size of attached photos, whatever the form says', () => {
		const old = 'user_1/3f0c1a52-2222-4a4a-8888-123456789abc.webp';
		const bare = 'user_1/3f0c1a52-3333-4a4a-8888-123456789abc.webp';
		const sizes = sizesOf(
			[
				{ path: old, width: 10, height: 20 },
				{ path: bare, width: null, height: null }
			],
			[`${path}=800x600`, `${old}=1x1`, `${bare}=5x5`]
		);
		expect(Object.fromEntries(sizes)).toEqual({
			[path]: { width: 800, height: 600 },
			[old]: { width: 10, height: 20 }
		});
	});
});
