// Customer payments (#46–48), "separate charges and transfers" (Technical.md 3.8): the customer pays
// the full price plus the service fee to the platform through Stripe Checkout, the platform keeps it
// until the order is completed, then transfers price minus commission to the repairer (the service
// fee always stays with the platform). Cancelling refunds the whole payment, fee included.
// Only the Stripe calls live here; the order state changes around them are in orders.ts.
import { SERVICE_FEE_LABEL } from '#lib/money.ts';
import { callStripe, type Stripe } from '#lib/server/stripe.ts';

/** Checkout pages live on Stripe; SvelteKit only redirects to origins we allow. */
export const STRIPE_CHECKOUT = { external: ['https://checkout.stripe.com'] };

/** How long the Checkout page stays valid. Stripe's minimum is 30 minutes. */
const CHECKOUT_MINUTES = 60;

export function createCheckoutSession(opts: {
	orderId: string;
	title: string;
	priceCents: number;
	/** Shown as its own line, so the customer sees what it is. 0 for orders from before the fee. */
	serviceFeeCents: number;
	customerEmail: string;
	origin: string;
}) {
	const orderUrl = `${opts.origin}/auftraege/${opts.orderId}`;
	return callStripe((s) =>
		s.checkout.sessions.create({
			mode: 'payment',
			line_items: [
				{
					quantity: 1,
					price_data: {
						currency: 'eur',
						unit_amount: opts.priceCents,
						product_data: { name: `Reparatur: ${opts.title}`.slice(0, 250) }
					}
				},
				...(opts.serviceFeeCents > 0
					? [
							{
								quantity: 1,
								price_data: {
									currency: 'eur' as const,
									unit_amount: opts.serviceFeeCents,
									product_data: {
										name: SERVICE_FEE_LABEL,
										description: '1,5 % des Reparaturpreises + 0,25 €, für jede Zahlungsart gleich'
									}
								}
							}
						]
					: [])
			],
			customer_email: opts.customerEmail,
			locale: 'de',
			client_reference_id: opts.orderId,
			metadata: { order_id: opts.orderId },
			// The transfer to the repairer later uses the same group, so Stripe links the two.
			payment_intent_data: {
				transfer_group: `order_${opts.orderId}`,
				metadata: { order_id: opts.orderId }
			},
			expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
			success_url: `${orderUrl}?zahlung=erfolgreich`,
			cancel_url: orderUrl
		})
	);
}

export function retrieveCheckoutSession(sessionId: string) {
	return callStripe((s) => s.checkout.sessions.retrieve(sessionId));
}

/** Closes an open Checkout page so it can't be paid anymore. Fails quietly if it's already closed. */
export async function expireCheckoutSession(sessionId: string) {
	try {
		await callStripe((s) => s.checkout.sessions.expire(sessionId));
	} catch {
		// Already paid or expired. A payment that still arrives is refunded by the webhook.
	}
}

/**
 * Refunds a payment, fully or (dispute decision, #53) a part of it. Safe to repeat: Stripe
 * returns the same refund for the same key.
 */
export async function refundPayment(
	paymentIntentId: string,
	amountCents?: number,
	/** Overrides the key, e.g. one per dispute, so a retry can never refund twice. */
	idempotencyKey?: string,
	metadata?: Record<string, string>
) {
	const refund = await callStripe((s) =>
		s.refunds.create(
			{
				payment_intent: paymentIntentId,
				reason: 'requested_by_customer',
				...(amountCents ? { amount: amountCents } : {}),
				...(metadata ? { metadata } : {})
			},
			{
				idempotencyKey:
					idempotencyKey ??
					(amountCents ? `refund-${paymentIntentId}-${amountCents}` : `refund-${paymentIntentId}`)
			}
		)
	);
	return refund.id;
}

/**
 * Sends the repairer's share to their connected account. `source_transaction` ties the transfer to
 * the customer's charge, so it works even while that money is still pending on the platform
 * balance (always the case in test mode). Safe to repeat thanks to the idempotency key.
 */
export async function transferPayout(opts: {
	orderId: string;
	paymentIntentId: string;
	amountCents: number;
	destination: string;
	/** Default `transfer-<orderId>`. A retry after a failed call needs a new key. */
	idempotencyKey?: string;
}) {
	const transfer = await callStripe(async (s) => {
		const intent = await s.paymentIntents.retrieve(opts.paymentIntentId);
		const charge = intent.latest_charge;
		return s.transfers.create(
			{
				amount: opts.amountCents,
				currency: 'eur',
				destination: opts.destination,
				transfer_group: `order_${opts.orderId}`,
				metadata: { order_id: opts.orderId },
				...(charge ? { source_transaction: typeof charge === 'string' ? charge : charge.id } : {})
			},
			{ idempotencyKey: opts.idempotencyKey ?? `transfer-${opts.orderId}` }
		);
	});
	return transfer.id;
}

export type CheckoutSession = Stripe.Checkout.Session;

/**
 * A transfer for this order that already reached Stripe (transfer_group `order_<id>`), so a
 * retry never pays out twice even when our database missed the id.
 */
export async function findOrderTransfer(orderId: string) {
	const list = await callStripe((s) =>
		s.transfers.list({ transfer_group: `order_${orderId}`, limit: 10 })
	);
	return list.data.find((t) => !t.reversed) ?? null;
}

/** A refund made for this dispute (metadata `dispute_id`), for the same reason. */
export async function findDisputeRefund(paymentIntentId: string, disputeId: string) {
	const list = await callStripe((s) =>
		s.refunds.list({ payment_intent: paymentIntentId, limit: 20 })
	);
	return (
		list.data.find((r) => r.metadata?.dispute_id === disputeId && r.status !== 'failed') ?? null
	);
}
