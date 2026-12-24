// Photo dimensions (perf follow-up): the browser knows the pixel size of every photo it shrinks
// (src/lib/images.ts) and sends it along with the photo's path as `<path>=<width>x<height>` in a
// hidden form field. The server stores it so pages can set `width`/`height` on the <img> and
// reserve its space before it loads. It is only a layout hint: a wrong value costs a layout
// shift, nothing else, so it is read leniently and anything odd is dropped.
// No env imports, so the browser, the server and scripts can all use it.

export type PhotoSize = { width: number; height: number };

/** Larger than any photo the browser uploads (1600 px), to reject garbage, not real photos. */
const MAX_SIDE = 10_000;

/** One hidden field value: `<path>=<width>x<height>`. */
export const photoSizeValue = (path: string, { width, height }: PhotoSize) =>
	`${path}=${width}x${height}`;

/** The sizes per path from the hidden fields; malformed or out-of-range entries are skipped. */
export function readPhotoSizes(values: readonly string[] = []): Map<string, PhotoSize> {
	const sizes = new Map<string, PhotoSize>();
	for (const value of values) {
		const at = value.lastIndexOf('=');
		const match = /^(\d{1,5})x(\d{1,5})$/.exec(value.slice(at + 1));
		if (at <= 0 || !match) continue;
		const [width, height] = [Number(match[1]), Number(match[2])];
		if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) continue;
		sizes.set(value.slice(0, at), { width, height });
	}
	return sizes;
}

/**
 * Sizes the browser sent for new photos, plus the stored ones of photos already attached: those
 * keep what they have, whatever the form says now.
 */
export function sizesOf(
	attached: readonly { path: string; width: number | null; height: number | null }[],
	sent: readonly string[] | undefined
): Map<string, PhotoSize> {
	const sizes = readPhotoSizes(sent);
	for (const p of attached) {
		sizes.delete(p.path);
		if (p.width && p.height) sizes.set(p.path, { width: p.width, height: p.height });
	}
	return sizes;
}

/** `width`/`height` attributes for an <img>, or none when the size isn't known. */
export const sizeAttrs = (size: { width: number | null; height: number | null }) =>
	size.width && size.height ? { width: size.width, height: size.height } : {};
