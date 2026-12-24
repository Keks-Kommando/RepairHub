import { describe, expect, it } from 'vitest';
import { keyAction, swipeAction, tiltDegrees, SWIPE_THRESHOLD } from '#lib/swipe.ts';

describe('swipeAction', () => {
	it('right is Merken, left is Weg', () => {
		expect(swipeAction(SWIPE_THRESHOLD, 10)).toBe('save');
		expect(swipeAction(-SWIPE_THRESHOLD - 50, -20)).toBe('hide');
	});
	it('a tap or a swipe up opens the details', () => {
		expect(swipeAction(2, -3)).toBe('open');
		expect(swipeAction(20, -SWIPE_THRESHOLD)).toBe('open');
	});
	it('snaps back below the threshold', () => {
		expect(swipeAction(SWIPE_THRESHOLD - 1, 0)).toBeNull();
		expect(swipeAction(0, SWIPE_THRESHOLD * 2)).toBeNull();
	});
	it('a diagonal goes by the larger direction', () => {
		expect(swipeAction(150, -120)).toBe('save');
		expect(swipeAction(110, -160)).toBe('open');
	});
});

describe('keyAction', () => {
	it('maps the arrow keys', () => {
		expect(keyAction('ArrowRight')).toBe('save');
		expect(keyAction('ArrowLeft')).toBe('hide');
		expect(keyAction('ArrowUp')).toBe('open');
		expect(keyAction('ArrowDown')).toBeNull();
		expect(keyAction('a')).toBeNull();
	});
});

describe('tiltDegrees', () => {
	it('tilts with the drag and is capped', () => {
		expect(tiltDegrees(100)).toBe(5);
		expect(tiltDegrees(-1000)).toBe(-15);
	});
});
