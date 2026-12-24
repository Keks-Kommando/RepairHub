import { describe, expect, it } from 'vitest';
import { decisionSchema, settleDispute } from './disputes.ts';

// 80,00 € at 3 %: 2,40 € commission, 77,60 € payout.
// Old orders have no service fee; new ones pay 1,45 € on top (1,5 % + 0,25 €).
const order = {
	priceCents: 8000,
	commissionCents: 240,
	payoutCents: 7760,
	commissionRateBp: 300,
	serviceFeeCents: 0
};
const withFee = { ...order, serviceFeeCents: 145 };
const sum = (s: ReturnType<typeof settleDispute>) =>
	s.refundCents + s.payoutCents + s.commissionCents + s.serviceFeeKeptCents;

describe('dispute settlement', () => {
	it('full refund: everything back, nothing kept', () => {
		expect(settleDispute(order, 'full_refund')).toEqual({
			refundCents: 8000,
			payoutCents: 0,
			commissionCents: 0,
			serviceFeeKeptCents: 0,
			status: 'refunded'
		});
	});

	it('payout: the order’s normal split', () => {
		expect(settleDispute(order, 'payout')).toEqual({
			refundCents: 0,
			payoutCents: 7760,
			commissionCents: 240,
			serviceFeeKeptCents: 0,
			status: 'completed'
		});
	});

	it('partial refund: commission only on what the repairer keeps', () => {
		const s = settleDispute(order, 'partial_refund', 3000);
		expect(s).toEqual({
			refundCents: 3000,
			payoutCents: 4850,
			commissionCents: 150,
			serviceFeeKeptCents: 0,
			status: 'completed'
		});
		expect(sum(s)).toBe(8000);
	});

	it('split: half back, rounded down, and it always adds up', () => {
		const odd = {
			priceCents: 1999,
			commissionCents: 60,
			payoutCents: 1939,
			commissionRateBp: 300,
			serviceFeeCents: 55
		};
		const s = settleDispute(odd, 'split');
		expect(s.refundCents).toBe(999);
		expect(sum(s)).toBe(1999 + 55);
		expect(sum(settleDispute(order, 'split'))).toBe(8000);
	});

	it('refuses partial amounts of zero, the full price or more', () => {
		for (const bad of [0, 8000, 9000, -5, 12.5, null]) {
			expect(() => settleDispute(order, 'partial_refund', bad)).toThrow(RangeError);
		}
	});
});

describe('dispute settlement with the service fee', () => {
	it('full refund: the fee goes back too, the customer gets all 81,45 €', () => {
		const s = settleDispute(withFee, 'full_refund');
		expect(s).toEqual({
			refundCents: 8145,
			payoutCents: 0,
			commissionCents: 0,
			serviceFeeKeptCents: 0,
			status: 'refunded'
		});
		expect(sum(s)).toBe(8145);
	});

	it('partial refund: only part of the price back, the platform keeps the fee', () => {
		const s = settleDispute(withFee, 'partial_refund', 3000);
		expect(s).toEqual({
			refundCents: 3000,
			payoutCents: 4850,
			commissionCents: 150,
			serviceFeeKeptCents: 145,
			status: 'completed'
		});
		expect(sum(s)).toBe(8145);
	});

	it('payout: the repairer’s share is unchanged by the fee', () => {
		const s = settleDispute(withFee, 'payout');
		expect(s.payoutCents).toBe(7760);
		expect(s.serviceFeeKeptCents).toBe(145);
		expect(sum(s)).toBe(8145);
	});

	it('everything adds up to what was paid for any partial amount', () => {
		for (const refund of [1, 2, 99, 1234, 3999, 4000, 7999]) {
			expect(sum(settleDispute(withFee, 'partial_refund', refund))).toBe(8145);
		}
		expect(sum(settleDispute(withFee, 'split'))).toBe(8145);
	});

	it('a partial refund can’t reach into the fee', () => {
		expect(() => settleDispute(withFee, 'partial_refund', 8000)).toThrow(RangeError);
		expect(() => settleDispute(withFee, 'partial_refund', 8100)).toThrow(RangeError);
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
