// Disputes (#53): reasons, decisions and the money of a decision. Pure, so it can be tested.
import { z } from 'zod';
import { commissionCents, formatCents, parseEuroToCents } from '#lib/money.ts';
import type { OrderStatus } from '#lib/status.ts';

export const disputeReasons = [
	'not_repaired',
	'damaged',
	'not_returned',
	'not_as_agreed',
	'other'
] as const;
export type DisputeReason = (typeof disputeReasons)[number];

export const disputeReasonLabels: Record<DisputeReason, string> = {
	not_repaired: 'Nicht oder nicht richtig repariert',
	damaged: 'Gerät beschädigt',
	not_returned: 'Gerät nicht zurückbekommen',
	not_as_agreed: 'Nicht wie vereinbart',
	other: 'Sonstiges'
};

/** The customer can open a dispute once paid and until they confirm (or it is auto-confirmed). */
export const DISPUTABLE_STATUSES: readonly OrderStatus[] = ['paid', 'in_progress', 'repaired'];

export const disputeDecisions = ['full_refund', 'partial_refund', 'split', 'payout'] as const;
export type DisputeDecision = (typeof disputeDecisions)[number];

export const disputeDecisionLabels: Record<DisputeDecision, string> = {
	full_refund: 'Volle Erstattung an den Auftraggeber',
	partial_refund: 'Teilerstattung, Rest an den Reparateur',
	split: 'Halbe-halbe',
	payout: 'Auszahlung an den Reparateur'
};

export const DISPUTE_TEXT_MAX = 2000;

export const openDisputeSchema = z.object({
	reason: z.enum(disputeReasons, { message: 'Bitte einen Grund wählen' }),
	details: z
		.string()
		.trim()
		.min(20, 'Bitte beschreib das Problem in ein paar Sätzen')
		.max(DISPUTE_TEXT_MAX, `Höchstens ${DISPUTE_TEXT_MAX} Zeichen`)
});

export const statementSchema = z.object({
	body: z
		.string()
		.trim()
		.min(1, 'Bitte etwas schreiben')
		.max(DISPUTE_TEXT_MAX, `Höchstens ${DISPUTE_TEXT_MAX} Zeichen`)
});

export type Settlement = {
	/** Back to the customer (on a full refund including the service fee). */
	refundCents: number;
	/** To the repairer. */
	payoutCents: number;
	/** Kept by the platform. */
	commissionCents: number;
	/** Service fee the platform keeps (0 on a full refund). */
	serviceFeeKeptCents: number;
	/** Order status afterwards. */
	status: Extract<OrderStatus, 'refunded' | 'completed'>;
};

/**
 * What a decision means in money. The parts always add up to what the customer paid:
 * refund + payout + commission + kept service fee = price + service fee.
 * - Volle Erstattung: everything back, service fee included (business plan), no commission.
 * - Auszahlung: the normal split from the order; the platform keeps the service fee.
 * - Teilerstattung (amount): that amount of the price back; of the rest, the usual commission
 *   and the remainder to the repairer. The service fee is only refunded on a full refund, so the
 *   platform keeps it here (open question for the business plan, which doesn't say).
 * - Halbe-halbe: Teilerstattung of half the price (rounded down to the cent).
 * Throws on an amount that isn't between 1 cent and the price minus 1 cent.
 */
export function settleDispute(
	o: {
		priceCents: number;
		payoutCents: number;
		commissionCents: number;
		commissionRateBp: number;
		serviceFeeCents: number;
	},
	decision: DisputeDecision,
	partialRefundCents?: number | null
): Settlement {
	if (decision === 'full_refund') {
		return {
			refundCents: o.priceCents + o.serviceFeeCents,
			payoutCents: 0,
			commissionCents: 0,
			serviceFeeKeptCents: 0,
			status: 'refunded'
		};
	}
	if (decision === 'payout') {
		return {
			refundCents: 0,
			payoutCents: o.payoutCents,
			commissionCents: o.commissionCents,
			serviceFeeKeptCents: o.serviceFeeCents,
			status: 'completed'
		};
	}
	const refund = decision === 'split' ? Math.floor(o.priceCents / 2) : (partialRefundCents ?? 0);
	if (!Number.isInteger(refund) || refund < 1 || refund >= o.priceCents) {
		throw new RangeError(
			`Die Teilerstattung muss zwischen 0,01 € und ${formatCents(o.priceCents - 1)} liegen.`
		);
	}
	const rest = o.priceCents - refund;
	const commission = commissionCents(rest, o.commissionRateBp);
	return {
		refundCents: refund,
		payoutCents: rest - commission,
		commissionCents: commission,
		serviceFeeKeptCents: o.serviceFeeCents,
		status: 'completed'
	};
}

export const decisionSchema = z
	.object({
		decision: z.enum(disputeDecisions, { message: 'Bitte eine Entscheidung wählen' }),
		refund: z.string().trim(),
		note: z
			.string()
			.trim()
			.min(10, 'Bitte begründe die Entscheidung kurz (beide Seiten sehen sie)')
			.max(DISPUTE_TEXT_MAX)
	})
	.transform((d) => ({ ...d, refundCents: d.refund ? parseEuroToCents(d.refund) : null }))
	.refine((d) => d.decision !== 'partial_refund' || d.refundCents !== null, {
		message: 'Bitte einen Betrag angeben, z. B. 25,00',
		path: ['refund']
	});
