// Disputes (#53). The customer opens one on a paid order; the order goes to `disputed`, which
// stops the auto-confirm (the cron only confirms `repaired`) and the payout (only `completed`
// orders are paid out). Both sides and admins add statements; an admin decides, and the
// decision is carried out with the existing Stripe refund and transfer code.
import { and, asc, desc, eq, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
	DISPUTABLE_STATUSES,
	disputeDecisionLabels,
	disputeReasonLabels,
	settleDispute,
	type DisputeDecision,
	type DisputeReason
} from '#lib/disputes.ts';
import { formatCents } from '#lib/money.ts';
import { db } from '#lib/server/db/index.ts';
import {
	conversation,
	dispute,
	disputeStatement,
	message,
	messageImage,
	order,
	orderEvent,
	repairRequest,
	repairerProfile,
	user
} from '#lib/server/db/schema.ts';
import { DomainError, isUniqueViolation } from '#lib/server/errors.ts';
import { notifySafely } from '#lib/server/notifications.ts';
import {
	findDisputeRefund,
	findOrderTransfer,
	refundPayment,
	transferPayout
} from '#lib/server/payments.ts';
import { StripeCallError, stripeEnabled } from '#lib/server/stripe.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Role = 'customer' | 'repairer' | 'admin';

const roleLabels: Record<Role, string> = {
	customer: 'Auftraggeber',
	repairer: 'Reparateur',
	admin: 'RepairHub'
};

/** Admins to tell, without the people already told as a party or who wrote it themselves. */
async function adminIds(tx: Tx, except: string[]) {
	const rows = await tx
		.select({ id: user.id })
		.from(user)
		.where(and(eq(user.isAdmin, true), isNull(user.bannedAt)));
	return rows.map((r) => r.id).filter((id) => !except.includes(id));
}

async function titleOf(tx: Tx, requestId: string) {
	const [r] = await tx
		.select({ title: repairRequest.title })
		.from(repairRequest)
		.where(eq(repairRequest.id, requestId));
	return r?.title ?? 'Auftrag';
}

export async function openDispute(
	orderId: string,
	customerId: string,
	input: { reason: DisputeReason; details: string }
) {
	try {
		return await db.transaction(async (tx) => {
			const [current] = await tx.select().from(order).where(eq(order.id, orderId)).for('update');
			if (!current || current.customerId !== customerId) {
				throw new DomainError('Auftrag nicht gefunden.');
			}
			if (!DISPUTABLE_STATUSES.includes(current.status)) {
				throw new DomainError('In diesem Status kannst du kein Problem mehr melden.');
			}
			const [created] = await tx
				.insert(dispute)
				.values({
					orderId,
					openedBy: customerId,
					reason: input.reason,
					details: input.details,
					previousStatus: current.status
				})
				.returning({ id: dispute.id });
			await tx
				.update(order)
				.set({ status: 'disputed', autoConfirmAt: null })
				.where(eq(order.id, orderId));
			await tx.insert(orderEvent).values({
				orderId,
				actorId: customerId,
				fromStatus: current.status,
				toStatus: 'disputed',
				note: `Problem gemeldet: ${disputeReasonLabels[input.reason]}`
			});
			const requestTitle = await titleOf(tx, current.requestId);
			const base = {
				type: 'dispute_opened',
				orderId,
				disputeId: created.id,
				requestTitle
			} as const;
			await notifySafely(tx, current.repairerId, { ...base, forAdmin: false });
			await notifySafely(tx, await adminIds(tx, [current.customerId, current.repairerId]), {
				...base,
				forAdmin: true
			});
			return created.id;
		});
	} catch (e) {
		if (isUniqueViolation(e)) {
			throw new DomainError('Für diesen Auftrag gibt es schon einen Streitfall.');
		}
		throw e;
	}
}

/** A statement by the customer, the repairer or an admin while the dispute is open. */
export async function addStatement(
	disputeId: string,
	author: { id: string; isAdmin: boolean },
	body: string
) {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ dispute, order })
			.from(dispute)
			.innerJoin(order, eq(dispute.orderId, order.id))
			.where(eq(dispute.id, disputeId));
		if (!row) throw new DomainError('Streitfall nicht gefunden.');
		const role: Role | null =
			row.order.customerId === author.id
				? 'customer'
				: row.order.repairerId === author.id
					? 'repairer'
					: author.isAdmin
						? 'admin'
						: null;
		if (!role) throw new DomainError('Streitfall nicht gefunden.');
		if (row.dispute.status !== 'open')
			throw new DomainError('Der Streitfall ist schon entschieden.');

		await tx
			.insert(disputeStatement)
			.values({ disputeId, authorId: author.id, authorRole: role, body });

		const requestTitle = await titleOf(tx, row.order.requestId);
		const base = {
			type: 'dispute_statement',
			orderId: row.order.id,
			disputeId,
			requestTitle,
			authorLabel: roleLabels[role],
			preview: body
		} as const;
		const parties = [row.order.customerId, row.order.repairerId].filter((id) => id !== author.id);
		await notifySafely(tx, parties, { ...base, forAdmin: false });
		const admins = await adminIds(tx, [author.id, row.order.customerId, row.order.repairerId]);
		await notifySafely(tx, admins, { ...base, forAdmin: true });
	});
}

/**
 * Step 1 of an admin's decision: it is stored with its amounts and can't be changed after
 * that. Step 2 (executeDispute) carries it out; if Stripe fails there, the admin retries
 * step 2 only, with exactly the stored amounts.
 */
export async function decideDispute(
	adminId: string,
	disputeId: string,
	input: { decision: DisputeDecision; refundCents: number | null; note: string }
) {
	await db.transaction(async (tx) => {
		const [d] = await tx.select().from(dispute).where(eq(dispute.id, disputeId)).for('update');
		if (!d) throw new DomainError('Streitfall nicht gefunden.');
		if (d.status !== 'open') throw new DomainError('Der Streitfall ist schon entschieden.');
		if (d.decision) {
			throw new DomainError(
				'Die Entscheidung steht schon fest. Falls die Ausführung fehlgeschlagen ist: „Erneut ausführen“.'
			);
		}
		const [current] = await tx.select().from(order).where(eq(order.id, d.orderId)).for('update');
		if (current?.status !== 'disputed')
			throw new DomainError('Der Auftrag ist nicht im Streitfall.');

		let settlement;
		try {
			settlement = settleDispute(current, input.decision, input.refundCents);
		} catch (e) {
			if (e instanceof RangeError) throw new DomainError(e.message);
			throw e;
		}
		await tx
			.update(dispute)
			.set({
				decision: input.decision,
				refundCents: settlement.refundCents,
				payoutCents: settlement.payoutCents,
				commissionCents: settlement.commissionCents,
				decisionNote: input.note,
				decidedBy: adminId,
				decidedAt: new Date()
			})
			.where(eq(dispute.id, disputeId));
	});
	return executeDispute(disputeId);
}

/** How long one run may hold the dispute before another may take over (crashed run). */
const EXECUTION_LEASE_MS = 2 * 60 * 1000;

/**
 * Step 2: refund and/or transfer through Stripe (sandbox), then the order goes to `refunded` or
 * `completed`. Each Stripe id is saved right away, so a retry skips what already happened. The
 * refund key is per dispute, never per amount. A repairer without an active payout account
 * gets the transfer later (releasePayout uses the decided amount).
 */
export async function executeDispute(disputeId: string) {
	const now = new Date();
	const [d] = await db
		.update(dispute)
		.set({ executionStartedAt: now, executionError: null })
		.where(
			and(
				eq(dispute.id, disputeId),
				eq(dispute.status, 'open'),
				isNotNull(dispute.decision),
				or(
					isNull(dispute.executionStartedAt),
					lt(dispute.executionStartedAt, new Date(now.getTime() - EXECUTION_LEASE_MS))
				)
			)
		)
		.returning();
	if (!d) {
		throw new DomainError('Die Entscheidung wird gerade ausgeführt oder ist schon erledigt.');
	}
	const [current] = await db.select().from(order).where(eq(order.id, d.orderId));
	const decision = d.decision!;
	const refundCents = d.refundCents ?? 0;
	const payoutCents = d.payoutCents ?? 0;
	const finalStatus = decision === 'full_refund' ? ('refunded' as const) : ('completed' as const);

	let refundId = d.stripeRefundId;
	let transferId = d.stripeTransferId;
	let payoutHeld = false;
	const pi = current.stripePaymentIntentId;
	const viaStripe = Boolean(pi && stripeEnabled);
	try {
		if (pi && stripeEnabled) {
			if (refundCents > 0 && !refundId) {
				// A refund that reached Stripe but not our database counts as done.
				refundId =
					(await findDisputeRefund(pi, d.id))?.id ??
					(await refundPayment(
						pi,
						finalStatus === 'refunded' ? undefined : refundCents,
						// Per dispute plus attempt: a failed call is replayed by Stripe for 24 h.
						`dispute-refund-${d.id}-${now.getTime()}`,
						{ dispute_id: d.id }
					));
				await db.update(dispute).set({ stripeRefundId: refundId }).where(eq(dispute.id, d.id));
			}
			if (payoutCents > 0 && !transferId) {
				const profile = await db.query.repairerProfile.findFirst({
					where: eq(repairerProfile.userId, current.repairerId)
				});
				if (profile?.stripeStatus === 'active' && profile.stripeAccountId) {
					transferId =
						(await findOrderTransfer(current.id))?.id ??
						(await transferPayout({
							orderId: current.id,
							paymentIntentId: pi,
							amountCents: payoutCents,
							destination: profile.stripeAccountId,
							idempotencyKey: `dispute-transfer-${d.id}-${now.getTime()}`
						}));
					await db
						.update(dispute)
						.set({ stripeTransferId: transferId })
						.where(eq(dispute.id, d.id));
				} else {
					payoutHeld = true;
				}
			}
		}
	} catch (e) {
		const reason =
			e instanceof StripeCallError ? e.stripeMessage : e instanceof Error ? e.message : String(e);
		await db
			.update(dispute)
			.set({ executionError: reason.slice(0, 500), executionStartedAt: null })
			.where(eq(dispute.id, d.id));
		console.error('Dispute execution failed', d.id, e);
		throw new DomainError(
			`Stripe hat einen Fehler gemeldet: ${reason.slice(0, 200)}. Die Entscheidung ist gespeichert; „Erneut ausführen“ macht mit denselben Beträgen weiter.`
		);
	}

	await db.transaction(async (tx) => {
		await tx
			.update(dispute)
			.set({ status: 'resolved', executedAt: new Date(), executionError: null })
			.where(eq(dispute.id, d.id));
		await tx
			.update(order)
			.set({
				status: finalStatus,
				completedAt: finalStatus === 'completed' ? new Date() : current.completedAt,
				...(refundId ? { stripeRefundId: refundId } : {}),
				...(transferId ? { stripeTransferId: transferId } : {})
			})
			.where(eq(order.id, current.id));
		const money = [
			refundCents ? `${formatCents(refundCents)} erstattet` : null,
			payoutCents
				? `${formatCents(payoutCents)} ${payoutHeld ? 'zur Auszahlung vorgemerkt' : 'an den Reparateur'}`
				: null
		]
			.filter(Boolean)
			.join(', ');
		await tx.insert(orderEvent).values({
			orderId: current.id,
			actorId: d.decidedBy,
			fromStatus: 'disputed',
			toStatus: finalStatus,
			note: `Entscheidung: ${disputeDecisionLabels[decision]}${money ? ` (${money})` : ''}. ${d.decisionNote ?? ''}`
		});
		const requestTitle = await titleOf(tx, current.requestId);
		await notifySafely(tx, current.customerId, {
			type: 'dispute_resolved',
			orderId: current.id,
			requestTitle,
			role: 'customer',
			amountCents: refundCents
		});
		await notifySafely(tx, current.repairerId, {
			type: 'dispute_resolved',
			orderId: current.id,
			requestTitle,
			role: 'repairer',
			amountCents: payoutCents
		});
	});
	return { payoutHeld, viaStripe };
}

const author = alias(user, 'author');

async function statementsOf(disputeId: string) {
	return db
		.select({
			id: disputeStatement.id,
			authorRole: disputeStatement.authorRole,
			authorName: author.name,
			body: disputeStatement.body,
			createdAt: disputeStatement.createdAt
		})
		.from(disputeStatement)
		.leftJoin(author, eq(disputeStatement.authorId, author.id))
		.where(eq(disputeStatement.disputeId, disputeId))
		.orderBy(asc(disputeStatement.createdAt));
}

/** The dispute of an order with its statements, for the order page (participants only). */
export async function getDisputeForOrder(orderId: string) {
	const [d] = await db.select().from(dispute).where(eq(dispute.orderId, orderId));
	if (!d) return null;
	return {
		...d,
		reasonLabel: disputeReasonLabels[d.reason],
		decisionLabel: d.decision ? disputeDecisionLabels[d.decision] : null,
		statements: await statementsOf(d.id)
	};
}

const customer = alias(user, 'customer');
const repairer = alias(user, 'repairer');

export async function countOpenDisputes() {
	const [row] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(dispute)
		.where(eq(dispute.status, 'open'));
	return row.n;
}

export async function listDisputes(view: 'open' | 'resolved') {
	return db
		.select({
			id: dispute.id,
			reason: dispute.reason,
			status: dispute.status,
			decision: dispute.decision,
			createdAt: dispute.createdAt,
			decidedAt: dispute.decidedAt,
			orderId: order.id,
			priceCents: order.priceCents,
			requestTitle: repairRequest.title,
			customerName: customer.name,
			repairerName: repairer.name,
			statements: sql<number>`(select count(*)::int from ${disputeStatement} s where s.dispute_id = "dispute"."id")`
		})
		.from(dispute)
		.innerJoin(order, eq(dispute.orderId, order.id))
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.innerJoin(customer, eq(order.customerId, customer.id))
		.innerJoin(repairer, eq(order.repairerId, repairer.id))
		.where(eq(dispute.status, view))
		.orderBy(view === 'open' ? asc(dispute.createdAt) : desc(dispute.decidedAt))
		.limit(200);
}

/** Everything an admin needs to decide, including the order's chat (images via /api/chat-images). */
export async function getDisputeForAdmin(disputeId: string) {
	const [row] = await db
		.select({
			dispute,
			order,
			requestTitle: repairRequest.title,
			customerName: customer.name,
			repairerName: repairer.name,
			payoutStatus: repairerProfile.stripeStatus,
			conversationId: conversation.id
		})
		.from(dispute)
		.innerJoin(order, eq(dispute.orderId, order.id))
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.innerJoin(customer, eq(order.customerId, customer.id))
		.innerJoin(repairer, eq(order.repairerId, repairer.id))
		.leftJoin(repairerProfile, eq(repairerProfile.userId, order.repairerId))
		.leftJoin(
			conversation,
			and(
				eq(conversation.requestId, order.requestId),
				eq(conversation.repairerId, order.repairerId)
			)
		)
		.where(eq(dispute.id, disputeId));
	if (!row) return null;

	const chat = row.conversationId
		? await db
				.select({
					id: message.id,
					senderId: message.senderId,
					body: message.body,
					createdAt: message.createdAt,
					imageIds: sql<string[]>`coalesce((
						select array_agg(mi.id order by mi.sort_order)
						from ${messageImage} mi where mi.message_id = "message"."id"
					), '{}')`
				})
				.from(message)
				.where(eq(message.conversationId, row.conversationId))
				.orderBy(desc(message.createdAt))
				.limit(60)
		: [];

	return {
		...row,
		reasonLabel: disputeReasonLabels[row.dispute.reason],
		decisionLabel: row.dispute.decision ? disputeDecisionLabels[row.dispute.decision] : null,
		statements: await statementsOf(disputeId),
		chat: chat.reverse()
	};
}
