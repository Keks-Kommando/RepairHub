import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.ts';
import {
	conversation,
	dispute,
	order,
	orderEvent,
	quote,
	repairRequest,
	repairerProfile,
	user
} from '#lib/server/db/schema.ts';
import { DomainError } from '#lib/server/errors.ts';
import {
	createCheckoutSession,
	expireCheckoutSession,
	refundPayment,
	retrieveCheckoutSession,
	findOrderTransfer,
	transferPayout,
	type CheckoutSession
} from '#lib/server/payments.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';
import { paymentsActive } from '#lib/server/settings.ts';
import { needsReviewSql } from '#lib/server/reviews.ts';
import {
	commissionCents,
	customerTotalCents,
	formatCents,
	SERVICE_FEE_FIXED_CENTS,
	SERVICE_FEE_RATE_BP,
	serviceFeeCents
} from '#lib/money.ts';
import { notifySafely } from '#lib/server/notifications.ts';
import type { OrderStatus } from '#lib/status.ts';

// 3 % as in the business plan. Each order stores its own rate, so older orders keep theirs.
const COMMISSION_RATE_BP = 300;
export const AUTO_CONFIRM_DAYS = 7;
/** Unpaid orders are cancelled after this (#49), so a request isn't blocked by an abandoned payment. */
export const UNPAID_ORDER_HOURS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;
export const autoConfirmDate = (from: Date) =>
	new Date(from.getTime() + AUTO_CONFIRM_DAYS * DAY_MS);

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Customer accepts a quote: request `assigned`, all other open quotes `rejected`, and an order
 * `awaiting_payment` that the customer pays next through Stripe Checkout (`startPayment`). The
 * request is taken right away, so nobody can accept a second quote while the payment is open;
 * an abandoned payment cancels the order, which reopens the request and its quotes.
 * Without Stripe (local testing) the payment is skipped and the order starts as `paid`.
 */
export async function acceptQuote(customerId: string, quoteId: string): Promise<string> {
	return db.transaction(async (tx) => {
		// The request first: two quotes of one request accepted at once would otherwise each hold
		// their own quote and wait for the other one (deadlock).
		await tx
			.select({ id: repairRequest.id })
			.from(repairRequest)
			.where(
				eq(
					repairRequest.id,
					tx.select({ id: quote.requestId }).from(quote).where(eq(quote.id, quoteId))
				)
			)
			.for('update');
		const [row] = await tx
			.select({ quote, request: repairRequest, repairerBannedAt: user.bannedAt })
			.from(quote)
			.innerJoin(repairRequest, eq(quote.requestId, repairRequest.id))
			.innerJoin(user, eq(quote.repairerId, user.id))
			.where(eq(quote.id, quoteId))
			.for('update');

		if (!row || row.request.customerId !== customerId) {
			throw new DomainError('Angebot nicht gefunden.');
		}
		if (row.request.status === 'assigned') {
			throw new DomainError('Für diese Anfrage wurde bereits ein Angebot angenommen.');
		}
		if (
			row.request.status !== 'open' ||
			row.quote.status !== 'pending' ||
			row.quote.validUntil <= new Date()
		) {
			throw new DomainError('Dieses Angebot kann nicht mehr angenommen werden.');
		}
		if (row.repairerBannedAt) {
			throw new DomainError('Dieser Reparateur ist gesperrt. Bitte wähle ein anderes Angebot.');
		}

		await tx
			.update(repairRequest)
			.set({ status: 'assigned' })
			.where(eq(repairRequest.id, row.request.id));
		await tx.update(quote).set({ status: 'accepted' }).where(eq(quote.id, quoteId));
		const rejected = await tx
			.update(quote)
			.set({ status: 'rejected' })
			.where(
				and(eq(quote.requestId, row.request.id), eq(quote.status, 'pending'), ne(quote.id, quoteId))
			)
			.returning({ repairerId: quote.repairerId });

		const commission = commissionCents(row.quote.priceCents, COMMISSION_RATE_BP);
		const [created] = await tx
			.insert(order)
			.values({
				requestId: row.request.id,
				quoteId,
				customerId,
				repairerId: row.quote.repairerId,
				priceCents: row.quote.priceCents,
				commissionRateBp: COMMISSION_RATE_BP,
				commissionCents: commission,
				payoutCents: row.quote.priceCents - commission,
				serviceFeeRateBp: SERVICE_FEE_RATE_BP,
				serviceFeeFixedCents: SERVICE_FEE_FIXED_CENTS,
				serviceFeeCents: serviceFeeCents(
					row.quote.priceCents,
					SERVICE_FEE_RATE_BP,
					SERVICE_FEE_FIXED_CENTS
				),
				handoverMode: row.quote.handoverMode,
				...(stripeEnabled ? { status: 'awaiting_payment' } : { status: 'paid', paidAt: new Date() })
			})
			.returning({ id: order.id });

		await tx.insert(orderEvent).values({
			orderId: created.id,
			actorId: customerId,
			toStatus: stripeEnabled ? 'awaiting_payment' : 'paid',
			note: stripeEnabled
				? 'Angebot angenommen'
				: 'Angebot angenommen (Zahlung übersprungen, Stripe ist nicht eingerichtet)'
		});

		await notifySafely(tx, row.quote.repairerId, {
			type: 'quote_accepted',
			orderId: created.id,
			requestTitle: row.request.title
		});
		await notifySafely(
			tx,
			rejected.map((q) => q.repairerId),
			{ type: 'quote_rejected', requestId: row.request.id, requestTitle: row.request.title }
		);

		return created.id;
	});
}

type Party = 'customer' | 'repairer' | 'either';

/**
 * Who hears about a status change (#41). Paid, in progress and repaired always concern one side;
 * completed and cancelled go to whoever didn't do it (both when the system did).
 */
const notifiedRoles: Partial<Record<OrderStatus, ('customer' | 'repairer')[] | 'others'>> = {
	paid: ['repairer'],
	in_progress: ['customer'],
	repaired: ['customer'],
	completed: 'others',
	cancelled: 'others'
};

async function notifyStatusChange(
	tx: Tx,
	current: typeof order.$inferSelect,
	to: OrderStatus,
	actorId: string | null,
	extra: { autoConfirmAt?: Date | null; reason?: string }
) {
	const roles = notifiedRoles[to];
	if (!roles) return;
	const [request] = await tx
		.select({ title: repairRequest.title })
		.from(repairRequest)
		.where(eq(repairRequest.id, current.requestId));
	const recipients =
		roles === 'others'
			? (['customer', 'repairer'] as const).filter(
					(role) => (role === 'customer' ? current.customerId : current.repairerId) !== actorId
				)
			: roles;
	for (const role of recipients) {
		await notifySafely(tx, role === 'customer' ? current.customerId : current.repairerId, {
			type: `order_${to}` as 'order_paid',
			orderId: current.id,
			requestTitle: request?.title ?? 'Auftrag',
			role,
			automatic: actorId === null,
			autoConfirmAt: extra.autoConfirmAt,
			reason: extra.reason
		});
	}
}

/**
 * Shared core of every status change (Technical.md 6.2): locks the order, checks
 * who may act and from which status, then updates it and logs an order event.
 * `actorId: null` is the system (Stripe webhook), which may act for either side.
 */
async function transition(
	tx: Tx,
	opts: {
		orderId: string;
		actorId: string | null;
		party: Party;
		from: OrderStatus[];
		to: OrderStatus;
		set?: Partial<typeof order.$inferInsert>;
		note?: string;
	}
) {
	const [current] = await tx.select().from(order).where(eq(order.id, opts.orderId)).for('update');

	const system = opts.actorId === null;
	const isCustomer = current?.customerId === opts.actorId;
	const isRepairer = current?.repairerId === opts.actorId;
	if (!current || (!system && !isCustomer && !isRepairer)) {
		throw new DomainError('Auftrag nicht gefunden.');
	}

	const allowed =
		system ||
		opts.party === 'either' ||
		(opts.party === 'customer' && isCustomer) ||
		(opts.party === 'repairer' && isRepairer);
	if (!allowed) throw new DomainError('Dazu bist du bei diesem Auftrag nicht berechtigt.');
	if (!opts.from.includes(current.status)) {
		throw new DomainError('Diese Aktion ist im aktuellen Status nicht möglich.');
	}

	await tx
		.update(order)
		.set({ ...opts.set, status: opts.to })
		.where(eq(order.id, opts.orderId));
	await tx.insert(orderEvent).values({
		orderId: opts.orderId,
		actorId: opts.actorId,
		fromStatus: current.status,
		toStatus: opts.to,
		note: opts.note || null
	});
	await notifyStatusChange(tx, current, opts.to, opts.actorId, {
		autoConfirmAt: opts.set?.autoConfirmAt,
		// Only a reason someone typed; automatic notes are covered by the notification text.
		reason: opts.to === 'cancelled' && opts.actorId ? opts.note : undefined
	});

	return current;
}

export function markInProgress(orderId: string, actorId: string) {
	return db.transaction((tx) =>
		transition(tx, {
			orderId,
			actorId,
			party: 'repairer',
			from: ['paid'],
			to: 'in_progress',
			note: 'Gerät erhalten, Reparatur begonnen'
		})
	);
}

export function markRepaired(orderId: string, actorId: string, returnTracking?: string) {
	const now = new Date();
	return db.transaction((tx) =>
		transition(tx, {
			orderId,
			actorId,
			party: 'repairer',
			from: ['in_progress'],
			to: 'repaired',
			set: {
				repairedAt: now,
				autoConfirmAt: autoConfirmDate(now),
				...(returnTracking ? { returnTracking } : {})
			},
			note: returnTracking ? `Rücksendung: ${returnTracking}` : undefined
		})
	);
}

export async function confirmCompleted(orderId: string, actorId: string) {
	await db.transaction((tx) =>
		transition(tx, {
			orderId,
			actorId,
			party: 'customer',
			from: ['repaired'],
			to: 'completed',
			set: { completedAt: new Date() },
			note: 'Reparatur bestätigt'
		})
	);
	// The order is completed either way; a payout that fails now is retried later (releasePayout).
	try {
		await releasePayout(orderId);
	} catch (e) {
		console.error('Payout failed for order', orderId, e);
	}
}

/**
 * Cron (#49): the customer didn't react for 7 days after "repariert", so the order completes and
 * the repairer is paid. Checks the date again under the lock, so a confirmation in between wins.
 */
export async function autoConfirmOrder(orderId: string): Promise<boolean> {
	const confirmed = await db.transaction(async (tx) => {
		const [current] = await tx
			.select({ status: order.status, autoConfirmAt: order.autoConfirmAt })
			.from(order)
			.where(eq(order.id, orderId))
			.for('update');
		if (current?.status !== 'repaired' || !current.autoConfirmAt) return false;
		if (current.autoConfirmAt > new Date()) return false;
		await transition(tx, {
			orderId,
			actorId: null,
			party: 'either',
			from: ['repaired'],
			to: 'completed',
			set: { completedAt: new Date() },
			note: `Automatisch bestätigt, ${AUTO_CONFIRM_DAYS} Tage ohne Rückmeldung`
		});
		return true;
	});
	if (confirmed) {
		// Like a manual confirmation: a payout that fails now is retried by the next cron run.
		try {
			await releasePayout(orderId);
		} catch (e) {
			console.error('Payout failed for order', orderId, e);
		}
	}
	return confirmed;
}

/**
 * Cron (#49): an order that still waits for payment after 24 hours is cancelled, which reopens the
 * request. A Checkout page that is still open is left alone: Stripe closes it within the hour and
 * the webhook cancels the order then. One that was paid after all is applied instead.
 */
export async function cancelUnpaidOrder(orderId: string): Promise<boolean> {
	const current = await db.query.order.findFirst({ where: eq(order.id, orderId) });
	if (current?.status !== 'awaiting_payment') return false;

	let session: CheckoutSession | null = null;
	if (current.stripeCheckoutSessionId && stripeEnabled) {
		session = await retrieveCheckoutSession(current.stripeCheckoutSessionId);
		if (session.status === 'open') return false;
	}

	return db.transaction(async (tx) => {
		if (session?.status === 'complete') {
			await applyCheckoutSession(session, { tx });
			return false;
		}
		const [locked] = await tx
			.select({ status: order.status })
			.from(order)
			.where(eq(order.id, orderId))
			.for('update');
		if (locked?.status !== 'awaiting_payment') return false;
		await cancelInTx(
			tx,
			orderId,
			null,
			`Nicht innerhalb von ${UNPAID_ORDER_HOURS} Stunden bezahlt, automatisch storniert`
		);
		return true;
	});
}

/**
 * Either side can cancel before work starts. A paid order is refunded in full (#48); an open
 * Checkout page is closed so it can't be paid anymore. The request opens again: new quotes can
 * come in, and the quotes rejected by this acceptance become open again so the customer can pick one.
 */
export function cancelOrder(orderId: string, actorId: string, reason?: string) {
	return db.transaction((tx) => cancelInTx(tx, orderId, actorId, reason));
}

async function cancelInTx(tx: Tx, orderId: string, actorId: string | null, reason?: string) {
	const cancelled = await transition(tx, {
		orderId,
		actorId,
		party: 'either',
		from: ['awaiting_payment', 'paid'],
		to: 'cancelled',
		note: reason
	});

	if (cancelled.status === 'paid' && cancelled.stripePaymentIntentId) {
		// Inside the transaction: if Stripe refuses the refund, the order stays as it was.
		const refundId = await refundPayment(cancelled.stripePaymentIntentId);
		await tx.update(order).set({ stripeRefundId: refundId }).where(eq(order.id, orderId));
		await tx.insert(orderEvent).values({
			orderId,
			actorId: null,
			fromStatus: 'cancelled',
			toStatus: 'cancelled',
			note: `${formatCents(customerTotalCents(cancelled))} werden erstattet. Die Gutschrift dauert je nach Zahlungsart ein paar Tage.`
		});
		const [request] = await tx
			.select({ title: repairRequest.title })
			.from(repairRequest)
			.where(eq(repairRequest.id, cancelled.requestId));
		await notifySafely(tx, cancelled.customerId, {
			type: 'order_refunded',
			orderId,
			requestTitle: request?.title ?? 'Auftrag',
			amountCents: customerTotalCents(cancelled)
		});
	} else if (cancelled.status === 'awaiting_payment' && cancelled.stripeCheckoutSessionId) {
		await expireCheckoutSession(cancelled.stripeCheckoutSessionId);
	}

	await tx
		.update(repairRequest)
		.set({ status: 'open' })
		.where(and(eq(repairRequest.id, cancelled.requestId), eq(repairRequest.status, 'assigned')));
	// Only an acceptance rejects quotes, and the previous cancellation restored its rejections,
	// so every rejected quote on this request was rejected by the order being cancelled.
	await tx
		.update(quote)
		.set({ status: 'pending' })
		.where(and(eq(quote.requestId, cancelled.requestId), eq(quote.status, 'rejected')));
}

/**
 * Link to Stripe Checkout for an order that waits for payment (#46). Reuses the open Checkout
 * page if there is one, otherwise opens a new one. Returns null if the order is paid already.
 * While the super admin has payments switched off, the order is marked paid without Stripe.
 */
export async function startPayment(
	orderId: string,
	customer: { id: string; email: string },
	origin: string
): Promise<string | null> {
	const [row] = await db
		.select({ order, title: repairRequest.title })
		.from(order)
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.where(and(eq(order.id, orderId), eq(order.customerId, customer.id)));
	if (!row) throw new DomainError('Auftrag nicht gefunden.');
	if (row.order.status !== 'awaiting_payment') return null;

	const active = await paymentsActive();
	if (row.order.stripeCheckoutSessionId && stripeEnabled) {
		const existing = await retrieveCheckoutSession(row.order.stripeCheckoutSessionId);
		if (existing.status === 'complete') {
			await applyCheckoutSession(existing);
			return null;
		}
		if (existing.status === 'open') {
			if (active && existing.url) return existing.url;
			// Switched off: close the page, so nobody can still pay real money for this order.
			// A payment that slips through anyway is refunded by the webhook (order no longer waits).
			if (!active) await expireCheckoutSession(existing.id);
		}
	}

	if (!active) {
		await db.transaction((tx) =>
			transition(tx, {
				orderId,
				actorId: customer.id,
				party: 'customer',
				from: ['awaiting_payment'],
				to: 'paid',
				set: { paidAt: new Date() },
				note: 'Zahlung übersprungen (Zahlungen sind vom Admin ausgeschaltet, es floss kein Geld)'
			})
		);
		return null;
	}

	const session = await createCheckoutSession({
		orderId,
		title: row.title,
		priceCents: row.order.priceCents,
		serviceFeeCents: row.order.serviceFeeCents,
		customerEmail: customer.email,
		origin
	});
	await db
		.update(order)
		.set({ stripeCheckoutSessionId: session.id })
		.where(and(eq(order.id, orderId), eq(order.status, 'awaiting_payment')));
	if (!session.url) throw new DomainError('Stripe hat keine Zahlungsseite geliefert.');
	return session.url;
}

/**
 * Brings an order in line with its Checkout page, from the webhook or when the customer comes back
 * from Stripe (so it also works locally, where no webhook arrives):
 * - paid → order `paid`. A payment for an order that's no longer waiting for one (cancelled in
 *   the meantime, or paid twice from two tabs) is refunded right away.
 * - expired, or an asynchronous payment (e.g. SEPA) failed → order cancelled, request reopens.
 */
export async function applyCheckoutSession(
	session: CheckoutSession,
	opts: { paymentFailed?: boolean; tx?: Tx } = {}
) {
	const orderId = session.metadata?.order_id;
	if (!orderId) return;

	const run = async (tx: Tx) => {
		const [current] = await tx.select().from(order).where(eq(order.id, orderId)).for('update');
		if (!current) return;
		const paymentIntentId =
			typeof session.payment_intent === 'string'
				? session.payment_intent
				: session.payment_intent?.id;

		if (session.status === 'complete' && session.payment_status === 'paid' && paymentIntentId) {
			if (current.status === 'awaiting_payment') {
				await transition(tx, {
					orderId,
					actorId: null,
					party: 'either',
					from: ['awaiting_payment'],
					to: 'paid',
					set: {
						paidAt: new Date(),
						stripeCheckoutSessionId: session.id,
						stripePaymentIntentId: paymentIntentId
					},
					note: `Zahlung über ${formatCents(customerTotalCents(current))} eingegangen`
				});
			} else if (current.stripePaymentIntentId !== paymentIntentId) {
				await refundPayment(paymentIntentId);
				console.warn('Refunded a payment for order', orderId, 'in status', current.status);
			}
			return;
		}

		const failed = session.status === 'expired' || opts.paymentFailed;
		if (
			failed &&
			current.status === 'awaiting_payment' &&
			current.stripeCheckoutSessionId === session.id
		) {
			await cancelInTx(
				tx,
				orderId,
				null,
				session.status === 'expired'
					? 'Zahlung nicht abgeschlossen, die Zahlungsseite ist abgelaufen'
					: 'Zahlung fehlgeschlagen'
			);
		}
	};

	if (opts.tx) await run(opts.tx);
	else await db.transaction(run);
}

/** Checks the order's open Checkout page with Stripe (customer back from Checkout, page loads). */
export async function syncPayment(orderId: string) {
	const current = await db.query.order.findFirst({ where: eq(order.id, orderId) });
	if (current?.status !== 'awaiting_payment' || !current.stripeCheckoutSessionId) return;
	await applyCheckoutSession(await retrieveCheckoutSession(current.stripeCheckoutSessionId));
}

/**
 * Pays the repairer of a completed order (#47): price minus commission goes to their connected
 * account. Held (returns false) while they have no active payout account; it's sent once they
 * finish onboarding (`releaseHeldPayouts`). Orders from before payments existed have nothing to pay.
 */
export async function releasePayout(orderId: string): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [current] = await tx.select().from(order).where(eq(order.id, orderId)).for('update');
		if (
			current?.status !== 'completed' ||
			!current.stripePaymentIntentId ||
			current.stripeTransferId
		) {
			return false;
		}
		const profile = await tx.query.repairerProfile.findFirst({
			where: eq(repairerProfile.userId, current.repairerId)
		});
		if (profile?.stripeStatus !== 'active' || !profile.stripeAccountId) return false;

		// After a dispute (#53) the repairer gets the decided share, not the original payout.
		const [settled] = await tx
			.select({ payoutCents: dispute.payoutCents })
			.from(dispute)
			.where(and(eq(dispute.orderId, orderId), eq(dispute.status, 'resolved')));
		const amountCents = settled ? (settled.payoutCents ?? 0) : current.payoutCents;
		if (amountCents <= 0) return false;

		// The order row is locked, so no second run can race us. A transfer that reached Stripe but
		// not our database counts as done; otherwise a fresh key per attempt, because Stripe
		// replays a failed call (or refuses changed parameters) for the same key for 24 h.
		const transferId =
			(await findOrderTransfer(orderId))?.id ??
			(await transferPayout({
				orderId,
				paymentIntentId: current.stripePaymentIntentId,
				amountCents,
				destination: profile.stripeAccountId,
				idempotencyKey: `transfer-${orderId}-${Date.now()}`
			}));
		await tx.update(order).set({ stripeTransferId: transferId }).where(eq(order.id, orderId));
		await tx.insert(orderEvent).values({
			orderId,
			actorId: null,
			fromStatus: 'completed',
			toStatus: 'completed',
			note: `${formatCents(amountCents)} an den Reparateur ausgezahlt`
		});
		const [request] = await tx
			.select({ title: repairRequest.title })
			.from(repairRequest)
			.where(eq(repairRequest.id, current.requestId));
		await notifySafely(tx, current.repairerId, {
			type: 'payout_sent',
			orderId,
			requestTitle: request?.title ?? 'Auftrag',
			amountCents
		});
		return true;
	});
}

/** Sends every payout that waited for this repairer's payout account. */
export async function releaseHeldPayouts(repairerId: string) {
	const held = await db
		.select({ id: order.id })
		.from(order)
		.where(
			and(
				eq(order.repairerId, repairerId),
				eq(order.status, 'completed'),
				isNotNull(order.stripePaymentIntentId),
				isNull(order.stripeTransferId)
			)
		);
	for (const { id } of held) {
		try {
			await releasePayout(id);
		} catch (e) {
			console.error('Payout failed for order', id, e);
		}
	}
}

/** Customer enters the tracking number after shipping the item. No status change. */
export async function setOutboundTracking(orderId: string, actorId: string, tracking: string) {
	const updated = await db
		.update(order)
		.set({ outboundTracking: tracking })
		.where(
			and(
				eq(order.id, orderId),
				eq(order.customerId, actorId),
				eq(order.handoverMode, 'shipping'),
				inArray(order.status, ['paid', 'in_progress'])
			)
		)
		.returning({ id: order.id });
	if (!updated.length) throw new DomainError('Sendungsnummer kann nicht mehr geändert werden.');
}

const customer = alias(user, 'customer');
const repairer = alias(user, 'repairer');

/** Order with both parties, or null if it doesn't exist or the user isn't part of it. */
export async function getOrderForUser(orderId: string, userId: string) {
	const [row] = await db
		.select({
			order,
			requestTitle: repairRequest.title,
			requestPlz: repairRequest.plz,
			requestCity: repairRequest.city,
			quoteMessage: quote.message,
			quotePartsNote: quote.partsNote,
			quoteEstimatedDays: quote.estimatedDays,
			quoteIncludesReturnShipping: quote.includesReturnShipping,
			customerName: customer.name,
			repairerName: repairer.name,
			conversationId: conversation.id
		})
		.from(order)
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.innerJoin(quote, eq(order.quoteId, quote.id))
		.leftJoin(
			conversation,
			and(
				eq(conversation.requestId, order.requestId),
				eq(conversation.repairerId, order.repairerId)
			)
		)
		.innerJoin(customer, eq(order.customerId, customer.id))
		.innerJoin(repairer, eq(order.repairerId, repairer.id))
		.where(
			and(eq(order.id, orderId), or(eq(order.customerId, userId), eq(order.repairerId, userId)))
		);
	if (!row) return null;

	const events = await db
		.select({
			id: orderEvent.id,
			toStatus: orderEvent.toStatus,
			note: orderEvent.note,
			createdAt: orderEvent.createdAt,
			actorName: user.name
		})
		.from(orderEvent)
		.leftJoin(user, eq(orderEvent.actorId, user.id))
		.where(eq(orderEvent.orderId, orderId))
		.orderBy(asc(orderEvent.createdAt));

	return { ...row, events };
}

/** All orders where the user is customer or repairer, newest first. */
export async function listOrdersForUser(userId: string) {
	const rows = await db
		.select({
			id: order.id,
			status: order.status,
			priceCents: order.priceCents,
			serviceFeeCents: order.serviceFeeCents,
			handoverMode: order.handoverMode,
			createdAt: order.createdAt,
			customerId: order.customerId,
			requestTitle: repairRequest.title,
			customerName: customer.name,
			repairerName: repairer.name,
			needsReview: needsReviewSql(userId)
		})
		.from(order)
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.innerJoin(customer, eq(order.customerId, customer.id))
		.innerJoin(repairer, eq(order.repairerId, repairer.id))
		.where(or(eq(order.customerId, userId), eq(order.repairerId, userId)))
		.orderBy(desc(order.createdAt));

	return rows.map(({ customerId, customerName, repairerName, serviceFeeCents, ...row }) => {
		const asCustomer = customerId === userId;
		return {
			...row,
			// What this user sees as the amount: the customer pays the service fee on top, the
			// repairer never sees it (it isn't their money).
			amountCents: asCustomer ? row.priceCents + serviceFeeCents : row.priceCents,
			role: asCustomer ? ('customer' as const) : ('repairer' as const),
			otherPartyName: asCustomer ? repairerName : customerName
		};
	});
}

/** The current (not cancelled) order of a request, for its owner. */
export async function getActiveOrderIdForRequest(requestId: string) {
	const [row] = await db
		.select({ id: order.id })
		.from(order)
		.where(and(eq(order.requestId, requestId), ne(order.status, 'cancelled')))
		.orderBy(desc(order.createdAt))
		.limit(1);
	return row?.id ?? null;
}
