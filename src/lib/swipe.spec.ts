import { describe, expect, it } from 'vitest';
import { flyOffFrame, keyAction, swipeAction, tiltDegrees, SWIPE_THRESHOLD } from '#lib/swipe.ts';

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

describe('flyOffFrame', () => {
	it('starts where the finger let go and ends past the card on its side', () => {
		expect(flyOffFrame(0, 1, 150, 400)).toEqual({ x: 150, rotate: tiltDegrees(150), opacity: 1 });
		const right = flyOffFrame(1, 1, 150, 400);
		expect(right.x).toBeGreaterThan(400);
		expect(right.rotate).toBe(15);
		const left = flyOffFrame(1, -1, 0, 400);
		expect(left.x).toBeLessThan(-400);
		expect(left.rotate).toBe(-15);
		expect(left.opacity).toBeCloseTo(0.4);
	});
	it('moves steadily outwards', () => {
		const xs = [0, 0.25, 0.5, 0.75, 1].map((p) => flyOffFrame(p, -1, 0, 300).x);
		for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeLessThan(xs[i - 1]);
	});
});
