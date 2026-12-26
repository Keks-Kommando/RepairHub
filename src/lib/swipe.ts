/**
 * Swipe gestures of the swipe view (#62). Right = "Merken" (onto the Merkliste), left = "Weg"
 * (hidden for me), up or a tap = open the details. Kept in one place so the mapping is easy to
 * change.
 */
export type SwipeAction = 'save' | 'hide' | 'open';

/** How far (px) the card must be dragged before letting go counts. */
export const SWIPE_THRESHOLD = 100;
/** Less movement than this is a tap, not a drag. */
export const TAP_SLOP = 8;

/** What letting go of the card after dragging it by (dx, dy) does; null = snap back. */
export function swipeAction(
	dx: number,
	dy: number,
	threshold = SWIPE_THRESHOLD
): SwipeAction | null {
	if (Math.abs(dx) < TAP_SLOP && Math.abs(dy) < TAP_SLOP) return 'open';
	// Mostly upwards: details. Mostly sideways: save or hide.
	if (-dy >= threshold && -dy > Math.abs(dx)) return 'open';
	if (Math.abs(dx) >= threshold && Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? 'save' : 'hide';
	return null;
}

/** Arrow keys on desktop. */
export function keyAction(key: string): SwipeAction | null {
	if (key === 'ArrowRight') return 'save';
	if (key === 'ArrowLeft') return 'hide';
	if (key === 'ArrowUp') return 'open';
	return null;
}

/** The card's tilt while dragging, in degrees, capped. */
export function tiltDegrees(dx: number): number {
	return Math.max(-15, Math.min(15, dx / 20));
}

/** How long a swiped card takes to fly off (motion-safe only). */
export const FLY_OFF_MS = 220;

/**
 * One frame of the fly-off: `p` runs 0 → 1, `dir` is 1 (right, "Merken") or -1 (left, "Weg"),
 * starting at the drag offset `fromX` and ending a bit more than a card width out to that side.
 */
export function flyOffFrame(p: number, dir: 1 | -1, fromX: number, width: number) {
	const eased = 1 - (1 - p) ** 2;
	const end = dir * (width * 1.2 + 40);
	const x = fromX + (end - fromX) * eased;
	return {
		x,
		rotate: tiltDegrees(fromX) + (dir * 15 - tiltDegrees(fromX)) * eased,
		opacity: 1 - eased * 0.6
	};
}
