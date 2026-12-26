// Browser-only helpers for photo uploads (Technical.md 3.3: max 1600 px, WebP).
import { THUMB_MAX_SIDE_PX } from '#lib/photo-paths.ts';
import type { PhotoSize } from '#lib/photo-sizes.ts';

export const PHOTO_MAX_SIDE_PX = 1600;
/** Original files larger than this are refused before shrinking (Technical.md 8). */
export const PHOTO_MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;

/** Draws the bitmap at most `maxSide` px on the long side and encodes it (WebP, else JPEG). */
async function encodeScaled(bitmap: ImageBitmap, maxSide: number, webpType: string) {
	const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	const ctx = canvas.getContext('2d')!;
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	const size = { width: canvas.width, height: canvas.height };

	const encode = (type: string, quality: number) =>
		new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
	// The thumbnail must have the same type as the photo (same extension, src/lib/photo-paths.ts).
	if (webpType === 'image/webp') {
		const webp = await encode('image/webp', 0.82);
		if (webp?.type === 'image/webp') return { blob: webp, size };
	}
	const jpeg = await encode('image/jpeg', 0.85);
	if (!jpeg) throw new Error('encode failed');
	return { blob: jpeg, size };
}

/**
 * Shrinks a photo to at most 1600 px on the long side and re-encodes it. This also drops
 * EXIF data such as the GPS position. Safari can't encode WebP, so it gets JPEG instead.
 * With `thumb`, also a small copy (384 px, same type) for cards; null if that failed.
 * `size` is the photo's pixel size, stored so pages can reserve its space (src/lib/photo-sizes.ts).
 * Throws if the browser can't read the format (e.g. HEIC outside Safari).
 */
export async function shrinkPhoto(
	file: File,
	{ thumb: withThumb = true } = {}
): Promise<{ photo: Blob; thumb: Blob | null; size: PhotoSize }> {
	const bitmap = await createImageBitmap(file);
	try {
		const { blob: photo, size } = await encodeScaled(bitmap, PHOTO_MAX_SIDE_PX, 'image/webp');
		const thumb = withThumb
			? (await encodeScaled(bitmap, THUMB_MAX_SIDE_PX, photo.type).catch(() => null))?.blob
			: null;
		return { photo, thumb: thumb?.type === photo.type ? thumb : null, size };
	} finally {
		bitmap.close();
	}
}
