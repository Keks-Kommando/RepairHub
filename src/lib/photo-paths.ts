// Photo thumbnails (perf follow-up): next to every new photo `<user>/<uuid>.<ext>` the browser
// uploads a small copy `<user>/<uuid>_thumb.<ext>`, same bucket. The image row's `has_thumb`
// says whether it is there; older photos have none and cards fall back to the original.
// No env imports, so the browser, the server and scripts can all use it.

/** The long side of a thumbnail: sharp on a 96–192 px card at 2x. */
export const THUMB_MAX_SIDE_PX = 384;

/** `<user>/<uuid>.webp` → `<user>/<uuid>_thumb.webp`. */
export function thumbPathOf(path: string): string {
	return path.replace(/\.(webp|jpg)$/, '_thumb.$1');
}

/** The paths plus the thumbnails that may belong to them, for deleting both. */
export function withThumbPaths(paths: string[]): string[] {
	return paths.flatMap((p) => [p, thumbPathOf(p)]);
}
