import { beforeEach, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	dispute,
	notification,
	order,
	quote,
	repairerProfile,
	user
} from '#lib/server/db/schema.ts';
import {
	acceptQuote,
	applyCheckoutSession,
	autoConfirmOrder,
	AUTO_CONFIRM_DAYS,
	cancelOrder,
	cancelUnpaidOrder,
	confirmCompleted,
	markInProgress,
	markRepaired,
	releaseHeldPayouts,
	releasePayout,
	startPayment
} from '#lib/server/orders.ts';
import { stripeFake, transferPayout } from '../../test/fake-payments.ts';
import { setPaymentsOff } from '#lib/server/settings.ts';
import {
	createOrder,
	createQuote,
	createRepairer,
	createRequest,
	createUser,
	daysFromNow,
	describeDb,
	eventsOf,
	getOrder,
	getQuoteRow,
	getRequestRow,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

const notificationsOf = (userId: string) =>
	db.select().from(notification).where(eq(notification.userId, userId));

/** A request with three open quotes from three repairers. */
async function requestWithQuotes(prices = [5000, 6000, 7000]) {
	const customer = await createUser();
	const request = await createRequest(customer.id);
	const quotes = [];
	for (const priceCents of prices) {
		const repairer = await createRepairer();
		quotes.push(await createQuote(request.id, repairer.id, { priceCents }));
	}
	return { customer, request, quotes };
}

describeDb('acceptQuote', () => {
	it('creates an order waiting for payment, takes the request and rejects the other quotes', async () => {
		const { customer, request, quotes } = await requestWithQuotes();
		const orderId = await acceptQuote(customer.id, quotes[0].id);

		const o = await getOrder(orderId);
		expect(o).toMatchObject({
			status: 'awaiting_payment',
			priceCents: 5000,
			commissionRateBp: 300,
			commissionCents: 150,
			payoutCents: 4850,
			paidAt: null
		});
		expect((await getRequestRow(request.id)).status).toBe('assigned');
		expect((await getQuoteRow(quotes[0].id)).status).toBe('accepted');
		expect((await getQuoteRow(quotes[1].id)).status).toBe('rejected');
		expect((await getQuoteRow(quotes[2].id)).status).toBe('rejected');
		const [event] = await eventsOf(orderId);
		expect(event).toMatchObject({ actorId: customer.id, toStatus: 'awaiting_payment' });
		// The accepted repairer and the two others hear about it.
		const accepted = await notificationsOf(quotes[0].repairerId);
		expect(accepted.map((n) => n.type)).toEqual(['quote_accepted']);
		expect((await notificationsOf(quotes[1].repairerId)).map((n) => n.type)).toEqual([
			'quote_rejected'
		]);
	});

	it.each([
		// price, commission (3 %, rounded half up to whole cents), payout
		[1, 0, 1],
		[16, 0, 16],
		[17, 1, 16],
		[4999, 150, 4849],
		[5050, 152, 4898],
		[10_000_000, 300_000, 9_700_000]
	])('splits %i cents into %i commission and %i payout', async (price, commission, payout) => {
		const { customer, quotes } = await requestWithQuotes([price]);
		const o = await getOrder(await acceptQuote(customer.id, quotes[0].id));
		expect(o.commissionCents).toBe(commission);
		expect(o.payoutCents).toBe(payout);
		expect(o.commissionCents + o.payoutCents).toBe(o.priceCents);
	});

	it('only lets the owner of the request accept', async () => {
		const { quotes } = await requestWithQuotes();
		const stranger = await createUser();
		await expect(acceptQuote(stranger.id, quotes[0].id)).rejects.toThrow('Angebot nicht gefunden.');
	});

	it('refuses a quote whose validity ended, at the exact second too', async () => {
		const { customer, quotes } = await requestWithQuotes();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(quotes[0].validUntil);
		await expect(acceptQuote(customer.id, quotes[0].id)).rejects.toThrow(
			'Dieses Angebot kann nicht mehr angenommen werden.'
		);
		vi.setSystemTime(quotes[0].validUntil.getTime() - 1000);
		await expect(acceptQuote(customer.id, quotes[0].id)).resolves.toBeTypeOf('string');
	});

	it('refuses a quote from a banned repairer', async () => {
		const { customer, quotes } = await requestWithQuotes();
		await db.update(user).set({ bannedAt: new Date() }).where(eq(user.id, quotes[0].repairerId));
		await expect(acceptQuote(customer.id, quotes[0].id)).rejects.toThrow('gesperrt');
	});

	it('accepts only one quote when two are accepted at the same time', async () => {
		const { customer, request, quotes } = await requestWithQuotes();
		const results = await Promise.allSettled([
			acceptQuote(customer.id, quotes[0].id),
			acceptQuote(customer.id, quotes[1].id)
		]);
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
		// The other one gets the normal message, not a database deadlock.
		const failed = results.find((r) => r.status === 'rejected');
		expect(failed?.reason.message).toBe('Für diese Anfrage wurde bereits ein Angebot angenommen.');
		const orders = await db.select().from(order).where(eq(order.requestId, request.id));
		expect(orders).toHaveLength(1);
	});
});

describeDb('status changes', () => {
	it('lets only the repairer start the work, and only once paid', async () => {
		const { order: o, customer, repairer } = await createOrder('paid');
		const stranger = await createUser();
		await expect(markInProgress(o.id, stranger.id)).rejects.toThrow('Auftrag nicht gefunden.');
		await expect(markInProgress(o.id, customer.id)).rejects.toThrow('nicht berechtigt');
		await markInProgress(o.id, repairer.id);
		expect((await getOrder(o.id)).status).toBe('in_progress');
		await expect(markInProgress(o.id, repairer.id)).rejects.toThrow('im aktuellen Status');
	});

	it('cannot start work on an unpaid order', async () => {
		const { order: o, repairer } = await createOrder('awaiting_payment');
		await expect(markInProgress(o.id, repairer.id)).rejects.toThrow('im aktuellen Status');
	});

	it(`sets the auto-confirm date ${AUTO_CONFIRM_DAYS} days after "repariert"`, async () => {
		const { order: o, repairer, customer } = await createOrder('in_progress');
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		await markRepaired(o.id, repairer.id, 'DHL123');
		const after = await getOrder(o.id);
		expect(after.status).toBe('repaired');
		expect(after.returnTracking).toBe('DHL123');
		expect(after.repairedAt).toEqual(new Date('2026-12-01T10:00:00Z'));
		expect(after.autoConfirmAt).toEqual(new Date('2026-12-08T10:00:00Z'));
		expect((await notificationsOf(customer.id)).map((n) => n.type)).toContain('order_repaired');
	});

	it('pays the repairer when the customer confirms', async () => {
		const { order: o, customer, repairer } = await createOrder('repaired');
		await confirmCompleted(o.id, customer.id);
		const after = await getOrder(o.id);
		expect(after.status).toBe('completed');
		expect(stripeFake.transfers).toHaveLength(1);
		expect(stripeFake.transfers[0]).toMatchObject({
			orderId: o.id,
			amountCents: 4850,
			destination: `acct_fake_${repairer.id}`
		});
		expect(after.stripeTransferId).toBe(stripeFake.transfers[0].id);
		expect((await notificationsOf(repairer.id)).map((n) => n.type)).toContain('payout_sent');
	});

	it('only the customer confirms', async () => {
		const { order: o, repairer } = await createOrder('repaired');
		await expect(confirmCompleted(o.id, repairer.id)).rejects.toThrow('nicht berechtigt');
		expect(stripeFake.transfers).toHaveLength(0);
	});
});

describeDb('payouts', () => {
	it('uses the payout stored on the order, not the current commission rate', async () => {
		// An older order with a 10 % commission.
		const { order: o, customer } = await createOrder('repaired', {
			priceCents: 9999,
			commissionRateBp: 1000
		});
		expect(o.payoutCents).toBe(8999);
		await confirmCompleted(o.id, customer.id);
		expect(stripeFake.transfers[0].amountCents).toBe(8999);
	});

	it('holds the payout without an active payout account and sends it once onboarding is done', async () => {
		const {
			order: o,
			customer,
			repairer
		} = await createOrder('repaired', {
			repairerStripeStatus: 'pending'
		});
		await confirmCompleted(o.id, customer.id);
		expect((await getOrder(o.id)).status).toBe('completed');
		expect((await getOrder(o.id)).stripeTransferId).toBeNull();
		expect(stripeFake.transfers).toHaveLength(0);

		await db
			.update(repairerProfile)
			.set({ stripeStatus: 'active' })
			.where(eq(repairerProfile.userId, repairer.id));
		await releaseHeldPayouts(repairer.id);
		expect(stripeFake.transfers).toHaveLength(1);
		expect((await getOrder(o.id)).stripeTransferId).toBe(stripeFake.transfers[0].id);
	});

	it('keeps the order completed when the transfer fails, and a retry pays exactly once', async () => {
		const { order: o, customer } = await createOrder('repaired');
		stripeFake.failNext.transfer = true;
		vi.spyOn(console, 'error').mockImplementation(() => {});
		await confirmCompleted(o.id, customer.id);
		expect((await getOrder(o.id)).status).toBe('completed');
		expect((await getOrder(o.id)).stripeTransferId).toBeNull();

		expect(await releasePayout(o.id)).toBe(true);
		expect(await releasePayout(o.id)).toBe(false);
		expect(stripeFake.transfers).toHaveLength(1);
		// The failed attempt and the retry used different idempotency keys.
		const keys = transferPayout.mock.calls.map(([opts]) => opts.idempotencyKey);
		expect(new Set(keys).size).toBe(2);
	});

	it('counts a transfer that reached Stripe but not our database as paid', async () => {
		const { order: o } = await createOrder('completed');
		stripeFake.transfers.push({
			id: 'tr_already_there',
			orderId: o.id,
			amountCents: 4850,
			destination: 'acct_x',
			key: 'old',
			reversed: false
		});
		expect(await releasePayout(o.id)).toBe(true);
		expect(stripeFake.transfers).toHaveLength(1);
		expect((await getOrder(o.id)).stripeTransferId).toBe('tr_already_there');
	});

	it('pays out the decided share after a dispute, and nothing when that share is zero', async () => {
		const { order: o, customer } = await createOrder('completed');
		const [d] = await db
			.insert(dispute)
			.values({
				orderId: o.id,
				openedBy: customer.id,
				reason: 'damaged',
				details: 'x',
				previousStatus: 'repaired',
				status: 'resolved',
				decision: 'partial_refund',
				refundCents: 2000,
				payoutCents: 2910,
				commissionCents: 90
			})
			.returning();
		expect(await releasePayout(o.id)).toBe(true);
		expect(stripeFake.transfers[0].amountCents).toBe(2910);

		const other = await createOrder('completed');
		await db.insert(dispute).values({
			...d,
			id: undefined,
			orderId: other.order.id,
			payoutCents: 0,
			refundCents: 5000
		});
		expect(await releasePayout(other.order.id)).toBe(false);
		expect(stripeFake.transfers).toHaveLength(1);
	});

	it('has nothing to pay for orders from before payments existed', async () => {
		const { order: o } = await createOrder('completed', {
			fields: { stripePaymentIntentId: null }
		});
		expect(await releasePayout(o.id)).toBe(false);
		expect(transferPayout).not.toHaveBeenCalled();
	});
});

describeDb('cancelOrder', () => {
	it('refunds a paid order in full and reopens the request with its quotes', async () => {
		const { customer, request, quotes } = await requestWithQuotes();
		const orderId = await acceptQuote(customer.id, quotes[0].id);
		await db
			.update(order)
			.set({ status: 'paid', stripePaymentIntentId: 'pi_paid' })
			.where(eq(order.id, orderId));
		await db.update(quote).set({ status: 'withdrawn' }).where(eq(quote.id, quotes[2].id));

		await cancelOrder(orderId, quotes[0].repairerId, 'Teil nicht lieferbar');

		const o = await getOrder(orderId);
		expect(o.status).toBe('cancelled');
		expect(stripeFake.refunds).toEqual([
			expect.objectContaining({
				paymentIntentId: 'pi_paid',
				amountCents: undefined,
				key: 'refund-pi_paid'
			})
		]);
		expect(o.stripeRefundId).toBe(stripeFake.refunds[0].id);
		expect((await getRequestRow(request.id)).status).toBe('open');
		expect((await getQuoteRow(quotes[1].id)).status).toBe('pending');
		// A withdrawn quote stays withdrawn; only rejections from this acceptance are undone.
		expect((await getQuoteRow(quotes[2].id)).status).toBe('withdrawn');
		const types = (await notificationsOf(customer.id)).map((n) => n.type);
		expect(types).toEqual(expect.arrayContaining(['order_cancelled', 'order_refunded']));
		// The customer can pick another quote now.
		await expect(acceptQuote(customer.id, quotes[1].id)).resolves.toBeTypeOf('string');
	});

	it('closes an open Checkout page instead of refunding an unpaid order', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		const session = stripeFake.session({ orderId: o.id });
		await db.update(order).set({ stripeCheckoutSessionId: session.id }).where(eq(order.id, o.id));
		await cancelOrder(o.id, customer.id);
		expect(stripeFake.expired).toEqual([session.id]);
		expect(stripeFake.refunds).toHaveLength(0);
	});

	it('leaves the order untouched when Stripe refuses the refund', async () => {
		const { order: o, customer, request } = await createOrder('paid');
		stripeFake.failNext.refund = true;
		await expect(cancelOrder(o.id, customer.id)).rejects.toThrow('Stripe');
		expect((await getOrder(o.id)).status).toBe('paid');
		expect((await getRequestRow(request.id)).status).toBe('assigned');
		expect(await eventsOf(o.id)).toHaveLength(0);
	});

	it('cannot cancel once the work started', async () => {
		const { order: o, customer } = await createOrder('in_progress');
		await expect(cancelOrder(o.id, customer.id)).rejects.toThrow('im aktuellen Status');
		expect(stripeFake.refunds).toHaveLength(0);
	});

	it('cannot cancel twice (no second refund)', async () => {
		const { order: o, customer } = await createOrder('paid');
		await cancelOrder(o.id, customer.id);
		await expect(cancelOrder(o.id, customer.id)).rejects.toThrow('im aktuellen Status');
		expect(stripeFake.refunds).toHaveLength(1);
	});
});

describeDb('applyCheckoutSession (webhook and return from Stripe)', () => {
	async function unpaidWithSession() {
		const created = await createOrder('awaiting_payment');
		const session = stripeFake.session({ orderId: created.order.id });
		await db
			.update(order)
			.set({ stripeCheckoutSessionId: session.id })
			.where(eq(order.id, created.order.id));
		return { ...created, session };
	}

	it('marks the order paid and tells the repairer', async () => {
		const { order: o, session, repairer } = await unpaidWithSession();
		await applyCheckoutSession(stripeFake.pay(session.id, 'pi_1'));
		const after = await getOrder(o.id);
		expect(after).toMatchObject({ status: 'paid', stripePaymentIntentId: 'pi_1' });
		expect(after.paidAt).toBeInstanceOf(Date);
		expect((await notificationsOf(repairer.id)).map((n) => n.type)).toEqual(['order_paid']);
	});

	it('handles the same webhook twice as one payment', async () => {
		const { order: o, session } = await unpaidWithSession();
		const paid = stripeFake.pay(session.id, 'pi_1');
		await applyCheckoutSession(paid);
		await applyCheckoutSession(paid);
		expect((await eventsOf(o.id)).filter((e) => e.toStatus === 'paid')).toHaveLength(1);
		expect(stripeFake.refunds).toHaveLength(0);
	});

	it('refunds a second payment from another tab', async () => {
		const { order: o, session } = await unpaidWithSession();
		const second = stripeFake.session({ orderId: o.id });
		await applyCheckoutSession(stripeFake.pay(session.id, 'pi_first'));
		await applyCheckoutSession(stripeFake.pay(second.id, 'pi_second'));
		expect((await getOrder(o.id)).stripePaymentIntentId).toBe('pi_first');
		expect(stripeFake.refunds.map((r) => r.paymentIntentId)).toEqual(['pi_second']);
	});

	it('refunds a payment that arrives after the order was cancelled', async () => {
		const { order: o, session, customer } = await unpaidWithSession();
		await cancelOrder(o.id, customer.id);
		await applyCheckoutSession(stripeFake.pay(session.id, 'pi_late'));
		expect((await getOrder(o.id)).status).toBe('cancelled');
		expect(stripeFake.refunds.map((r) => r.paymentIntentId)).toEqual(['pi_late']);
	});

	it('cancels the order when its Checkout page expired, and reopens the request', async () => {
		const { order: o, session, request } = await unpaidWithSession();
		await applyCheckoutSession(stripeFake.expire(session.id));
		expect((await getOrder(o.id)).status).toBe('cancelled');
		expect((await getRequestRow(request.id)).status).toBe('open');
	});

	it('ignores an expired page that is not the order’s current one', async () => {
		const { order: o } = await unpaidWithSession();
		const old = stripeFake.session({ orderId: o.id, status: 'expired' });
		await applyCheckoutSession(old);
		expect((await getOrder(o.id)).status).toBe('awaiting_payment');
	});

	it('cancels on a failed delayed payment (SEPA), but waits while it is still processing', async () => {
		const { order: o, session } = await unpaidWithSession();
		const processing = { ...session, status: 'complete', payment_status: 'unpaid' } as const;
		await applyCheckoutSession(processing);
		expect((await getOrder(o.id)).status).toBe('awaiting_payment');
		await applyCheckoutSession(processing, { paymentFailed: true });
		expect((await getOrder(o.id)).status).toBe('cancelled');
	});

	it('ignores sessions without an order', async () => {
		const { order: o, session } = await unpaidWithSession();
		await applyCheckoutSession({ ...stripeFake.pay(session.id), metadata: {} });
		expect((await getOrder(o.id)).status).toBe('awaiting_payment');
	});
});

describeDb('startPayment', () => {
	const origin = 'http://localhost:5173';

	it('opens a Checkout page once and reuses it while it is open', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		const first = await startPayment(o.id, customer, origin);
		const second = await startPayment(o.id, customer, origin);
		expect(first).toBe(second);
		expect(stripeFake.sessions.size).toBe(1);
	});

	it('opens a new page when the old one expired', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		await startPayment(o.id, customer, origin);
		const [old] = stripeFake.sessions.keys();
		stripeFake.expire(old);
		await startPayment(o.id, customer, origin);
		expect(stripeFake.sessions.size).toBe(2);
		expect((await getOrder(o.id)).stripeCheckoutSessionId).not.toBe(old);
	});

	it('applies a page that was paid meanwhile instead of opening another', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		await startPayment(o.id, customer, origin);
		stripeFake.pay([...stripeFake.sessions.keys()][0]);
		expect(await startPayment(o.id, customer, origin)).toBeNull();
		expect((await getOrder(o.id)).status).toBe('paid');
	});

	it('is only for the order’s customer', async () => {
		const { order: o, repairer } = await createOrder('awaiting_payment');
		await expect(startPayment(o.id, repairer, origin)).rejects.toThrow('Auftrag nicht gefunden.');
	});

	it('marks the order paid without Stripe while payments are switched off', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		await setPaymentsOff(true, customer.id);
		expect(await startPayment(o.id, customer, origin)).toBeNull();
		const after = await getOrder(o.id);
		expect(after).toMatchObject({ status: 'paid', stripePaymentIntentId: null });
		expect(after.paidAt).not.toBeNull();
		expect(stripeFake.sessions.size).toBe(0);
		const events = await eventsOf(o.id);
		expect(events.at(-1)).toMatchObject({ toStatus: 'paid', actorId: customer.id });
	});

	it('closes an open Checkout page when payments get switched off', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		await startPayment(o.id, customer, origin);
		const [open] = stripeFake.sessions.keys();
		await setPaymentsOff(true, customer.id);
		expect(await startPayment(o.id, customer, origin)).toBeNull();
		expect(stripeFake.sessions.get(open)?.status).toBe('expired');
		expect((await getOrder(o.id)).status).toBe('paid');
	});

	it('uses Stripe again once payments are switched back on', async () => {
		const { order: o, customer } = await createOrder('awaiting_payment');
		await setPaymentsOff(true, customer.id);
		await setPaymentsOff(false, customer.id);
		expect(await startPayment(o.id, customer, origin)).toMatch(/^https:/);
		expect((await getOrder(o.id)).status).toBe('awaiting_payment');
	});
});

describeDb('cron: cancelUnpaidOrder and autoConfirmOrder', () => {
	it('leaves an order alone while its Checkout page is still open', async () => {
		const { order: o } = await createOrder('awaiting_payment');
		const s = stripeFake.session({ orderId: o.id });
		await db.update(order).set({ stripeCheckoutSessionId: s.id }).where(eq(order.id, o.id));
		expect(await cancelUnpaidOrder(o.id)).toBe(false);
		expect((await getOrder(o.id)).status).toBe('awaiting_payment');
	});

	it('applies a payment that arrived without a webhook instead of cancelling', async () => {
		const { order: o } = await createOrder('awaiting_payment');
		const s = stripeFake.session({ orderId: o.id });
		await db.update(order).set({ stripeCheckoutSessionId: s.id }).where(eq(order.id, o.id));
		stripeFake.pay(s.id);
		expect(await cancelUnpaidOrder(o.id)).toBe(false);
		expect((await getOrder(o.id)).status).toBe('paid');
	});

	it('cancels an abandoned order and does nothing to a paid one', async () => {
		const unpaid = await createOrder('awaiting_payment');
		expect(await cancelUnpaidOrder(unpaid.order.id)).toBe(true);
		const after = await getOrder(unpaid.order.id);
		expect(after.status).toBe('cancelled');
		// Only the cancellation itself, no refund line: nothing was paid.
		expect(await eventsOf(unpaid.order.id)).toHaveLength(1);

		const paid = await createOrder('paid');
		expect(await cancelUnpaidOrder(paid.order.id)).toBe(false);
		expect(stripeFake.refunds).toHaveLength(0);
	});

	it('auto-confirms exactly at the auto-confirm time, not a second earlier', async () => {
		const at = new Date('2026-12-08T10:00:00Z');
		const { order: o } = await createOrder('repaired', { fields: { autoConfirmAt: at } });
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(at.getTime() - 1000);
		expect(await autoConfirmOrder(o.id)).toBe(false);
		vi.setSystemTime(at);
		expect(await autoConfirmOrder(o.id)).toBe(true);
		const after = await getOrder(o.id);
		expect(after.status).toBe('completed');
		expect(stripeFake.transfers).toHaveLength(1);
		const [event] = (await eventsOf(o.id)).filter(
			(e) => e.toStatus === 'completed' && e.fromStatus === 'repaired'
		);
		expect(event.actorId).toBeNull();
		// A second run finds nothing to do.
		expect(await autoConfirmOrder(o.id)).toBe(false);
	});

	it('never auto-confirms a disputed order', async () => {
		const { order: o } = await createOrder('disputed', {
			fields: { autoConfirmAt: daysFromNow(-1) }
		});
		expect(await autoConfirmOrder(o.id)).toBe(false);
		expect(
			await db
				.select()
				.from(order)
				.where(and(eq(order.id, o.id), eq(order.status, 'disputed')))
		).toHaveLength(1);
	});
});
