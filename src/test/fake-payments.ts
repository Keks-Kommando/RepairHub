// In-memory stand-in for src/lib/server/payments.ts (the only module that talks to Stripe), used
// by the DB tests. It behaves like Stripe where our code relies on it: idempotency keys return the
// same object, transfers are found by transfer group, refunds by dispute metadata.
import { vi } from 'vitest';
import { StripeCallError, type Stripe } from '#lib/server/stripe.ts';

export type CheckoutSession = Stripe.Checkout.Session;
type Refund = {
	id: string;
	paymentIntentId: string;
	amountCents?: number;
	key: string;
	metadata?: Record<string, string>;
};
type Transfer = {
	id: string;
	orderId: string;
	amountCents: number;
	destination: string;
	key: string;
	reversed: boolean;
};

let n = 0;
const nextId = (prefix: string) => `${prefix}_fake_${++n}`;

export const stripeFake = {
	sessions: new Map<string, CheckoutSession>(),
	refunds: [] as Refund[],
	transfers: [] as Transfer[],
	expired: [] as string[],
	/** Set to make the next refund / transfer call fail like a Stripe error (then cleared). */
	failNext: { refund: false, transfer: false },
	reset() {
		this.sessions.clear();
		this.refunds = [];
		this.transfers = [];
		this.expired = [];
		this.failNext = { refund: false, transfer: false };
		for (const fn of Object.values(spies)) fn.mockClear();
	},
	/** The customer pays the Checkout page. */
	pay(sessionId: string, paymentIntentId = nextId('pi')) {
		const s = this.sessions.get(sessionId)!;
		Object.assign(s, {
			status: 'complete',
			payment_status: 'paid',
			payment_intent: paymentIntentId
		});
		return s;
	},
	/** Stripe closes the Checkout page after its lifetime. */
	expire(sessionId: string) {
		Object.assign(this.sessions.get(sessionId)!, { status: 'expired' });
		return this.sessions.get(sessionId)!;
	},
	/** A session as it would come back from Stripe, without going through createCheckoutSession. */
	session(fields: Partial<CheckoutSession> & { orderId: string }): CheckoutSession {
		const { orderId, ...rest } = fields;
		const s = {
			id: nextId('cs'),
			object: 'checkout.session',
			status: 'open',
			payment_status: 'unpaid',
			payment_intent: null,
			url: 'https://checkout.stripe.com/c/pay/fake',
			metadata: { order_id: orderId },
			...rest
		} as CheckoutSession;
		this.sessions.set(s.id, s);
		return s;
	}
};

export const STRIPE_CHECKOUT = { external: ['https://checkout.stripe.com'] };

const spies = {
	createCheckoutSession: vi.fn(async (opts: { orderId: string; priceCents: number }) =>
		stripeFake.session({ orderId: opts.orderId, amount_total: opts.priceCents })
	),
	retrieveCheckoutSession: vi.fn(async (id: string) => {
		const s = stripeFake.sessions.get(id);
		if (!s) throw new StripeCallError(`No such checkout.session: ${id}`);
		return structuredClone(s);
	}),
	expireCheckoutSession: vi.fn(async (id: string) => {
		stripeFake.expired.push(id);
		const s = stripeFake.sessions.get(id);
		if (s?.status === 'open') s.status = 'expired';
	}),
	refundPayment: vi.fn(
		async (
			paymentIntentId: string,
			amountCents?: number,
			idempotencyKey?: string,
			metadata?: Record<string, string>
		) => {
			if (stripeFake.failNext.refund) {
				stripeFake.failNext.refund = false;
				throw new StripeCallError('Fake refund failure');
			}
			const key =
				idempotencyKey ??
				(amountCents ? `refund-${paymentIntentId}-${amountCents}` : `refund-${paymentIntentId}`);
			const existing = stripeFake.refunds.find((r) => r.key === key);
			if (existing) return existing.id;
			const refund = { id: nextId('re'), paymentIntentId, amountCents, key, metadata };
			stripeFake.refunds.push(refund);
			return refund.id;
		}
	),
	transferPayout: vi.fn(
		async (opts: {
			orderId: string;
			paymentIntentId: string;
			amountCents: number;
			destination: string;
			idempotencyKey?: string;
		}) => {
			if (stripeFake.failNext.transfer) {
				stripeFake.failNext.transfer = false;
				throw new StripeCallError('Fake transfer failure');
			}
			const key = opts.idempotencyKey ?? `transfer-${opts.orderId}`;
			const existing = stripeFake.transfers.find((t) => t.key === key);
			if (existing) return existing.id;
			const transfer = {
				id: nextId('tr'),
				orderId: opts.orderId,
				amountCents: opts.amountCents,
				destination: opts.destination,
				key,
				reversed: false
			};
			stripeFake.transfers.push(transfer);
			return transfer.id;
		}
	),
	findOrderTransfer: vi.fn(async (orderId: string) => {
		const t = stripeFake.transfers.find((t) => t.orderId === orderId && !t.reversed);
		return t ? { id: t.id } : null;
	}),
	findDisputeRefund: vi.fn(async (paymentIntentId: string, disputeId: string) => {
		const r = stripeFake.refunds.find(
			(r) => r.paymentIntentId === paymentIntentId && r.metadata?.dispute_id === disputeId
		);
		return r ? { id: r.id } : null;
	})
};

export const {
	createCheckoutSession,
	retrieveCheckoutSession,
	expireCheckoutSession,
	refundPayment,
	transferPayout,
	findOrderTransfer,
	findDisputeRefund
} = spies;
