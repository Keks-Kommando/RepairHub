// Disputes (#53). The customer opens one on a paid order; the order goes to `disputed`, which
// stops the auto-confirm (the cron only confirms `repaired`) and the payout (only `completed`
// orders are paid out). Both sides and admins add statements; an admin decides, and the
// decision is carried out with the existing Stripe refund and transfer code.
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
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
import { refundPayment, transferPayout } from '#lib/server/payments.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';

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
 * Carries out an admin's decision: refund and/or transfer through Stripe (sandbox), then the
 * order goes to `refunded` or `completed`. A repairer without an active payout account gets
 * the transfer later (releasePayout uses the decided amount).
 */
export async function resolveDispute(
	adminId: string,
	disputeId: string,
	input: { decision: DisputeDecision; refundCents: number | null; note: string }
) {
	return db.transaction(async (tx) => {
		const [d] = await tx.select().from(dispute).where(eq(dispute.id, disputeId)).for('update');
		if (!d) throw new DomainError('Streitfall nicht gefunden.');
		if (d.status !== 'open') throw new DomainError('Der Streitfall ist schon entschieden.');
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

		let refundId: string | null = null;
		let transferId: string | null = null;
		let payoutHeld = false;
		const pi = current.stripePaymentIntentId;
		if (pi && stripeEnabled) {
			if (settlement.refundCents > 0) {
				refundId = await refundPayment(
					pi,
					settlement.status === 'refunded' ? undefined : settlement.refundCents
				);
			}
			if (settlement.payoutCents > 0) {
				const profile = await tx.query.repairerProfile.findFirst({
					where: eq(repairerProfile.userId, current.repairerId)
				});
				if (profile?.stripeStatus === 'active' && profile.stripeAccountId) {
					transferId = await transferPayout({
						orderId: current.id,
						paymentIntentId: pi,
						amountCents: settlement.payoutCents,
						destination: profile.stripeAccountId
					});
				} else {
					payoutHeld = true;
				}
			}
		}

		const now = new Date();
		await tx
			.update(dispute)
			.set({
				status: 'resolved',
				decision: input.decision,
				refundCents: settlement.refundCents,
				payoutCents: settlement.payoutCents,
				commissionCents: settlement.commissionCents,
				decisionNote: input.note,
				decidedBy: adminId,
				decidedAt: now
			})
			.where(eq(dispute.id, disputeId));
		await tx
			.update(order)
			.set({
				status: settlement.status,
				completedAt: settlement.status === 'completed' ? now : current.completedAt,
				...(refundId ? { stripeRefundId: refundId } : {}),
				...(transferId ? { stripeTransferId: transferId } : {})
			})
			.where(eq(order.id, current.id));
		const money = [
			settlement.refundCents ? `${formatCents(settlement.refundCents)} erstattet` : null,
			settlement.payoutCents
				? `${formatCents(settlement.payoutCents)} ${payoutHeld ? 'zur Auszahlung vorgemerkt' : 'an den Reparateur'}`
				: null
		]
			.filter(Boolean)
			.join(', ');
		await tx.insert(orderEvent).values({
			orderId: current.id,
			actorId: adminId,
			fromStatus: 'disputed',
			toStatus: settlement.status,
			note: `Entscheidung: ${disputeDecisionLabels[input.decision]}${money ? ` (${money})` : ''}. ${input.note}`
		});

		const requestTitle = await titleOf(tx, current.requestId);
		await notifySafely(tx, current.customerId, {
			type: 'dispute_resolved',
			orderId: current.id,
			requestTitle,
			role: 'customer',
			amountCents: settlement.refundCents
		});
		await notifySafely(tx, current.repairerId, {
			type: 'dispute_resolved',
			orderId: current.id,
			requestTitle,
			role: 'repairer',
			amountCents: settlement.payoutCents
		});
		return { settlement, payoutHeld, viaStripe: Boolean(pi && stripeEnabled) };
	});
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
