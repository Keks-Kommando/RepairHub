import { describe, expect, it } from 'vitest';
import { decisionSchema, settleDispute } from './disputes.ts';

// 80,00 € at 3 %: 2,40 € commission, 77,60 € payout.
const order = { priceCents: 8000, commissionCents: 240, payoutCents: 7760, commissionRateBp: 300 };
const sum = (s: ReturnType<typeof settleDispute>) =>
	s.refundCents + s.payoutCents + s.commissionCents;

describe('dispute settlement', () => {
	it('full refund: everything back, nothing kept', () => {
		expect(settleDispute(order, 'full_refund')).toEqual({
			refundCents: 8000,
			payoutCents: 0,
			commissionCents: 0,
			status: 'refunded'
		});
	});

	it('payout: the order’s normal split', () => {
		expect(settleDispute(order, 'payout')).toEqual({
			refundCents: 0,
			payoutCents: 7760,
			commissionCents: 240,
			status: 'completed'
		});
	});

	it('partial refund: commission only on what the repairer keeps', () => {
		const s = settleDispute(order, 'partial_refund', 3000);
		expect(s).toEqual({
			refundCents: 3000,
			payoutCents: 4850,
			commissionCents: 150,
			status: 'completed'
		});
		expect(sum(s)).toBe(8000);
	});

	it('split: half back, rounded down, and it always adds up', () => {
		const odd = { priceCents: 1999, commissionCents: 60, payoutCents: 1939, commissionRateBp: 300 };
		const s = settleDispute(odd, 'split');
		expect(s.refundCents).toBe(999);
		expect(sum(s)).toBe(1999);
		expect(sum(settleDispute(order, 'split'))).toBe(8000);
	});

	it('refuses partial amounts of zero, the full price or more', () => {
		for (const bad of [0, 8000, 9000, -5, 12.5, null]) {
			expect(() => settleDispute(order, 'partial_refund', bad)).toThrow(RangeError);
		}
	});
});

describe('decision form', () => {
	it('reads the euro amount and wants a reason', () => {
		const ok = decisionSchema.safeParse({
			decision: 'partial_refund',
			refund: '25,50',
			note: 'Teilweise repariert, Akku fehlt.'
		});
		expect(ok.data?.refundCents).toBe(2550);
		const noNote = decisionSchema.safeParse({ decision: 'payout', refund: '', note: 'ok' });
		expect(noNote.error?.issues[0].path).toEqual(['note']);
		const noAmount = decisionSchema.safeParse({
			decision: 'partial_refund',
			refund: 'abc',
			note: 'Begründung hier.'
		});
		expect(noAmount.error?.issues[0].path).toEqual(['refund']);
	});
});
