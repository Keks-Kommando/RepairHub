// Reports (#52): users report requests, users, reviews and chat messages; admins work through
// the queue in /admin/meldungen. Chat messages flagged for contact details land there as
// system reports (reporter null).
import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { reportReasonLabels, reportTargetLabels, type ReportInput } from '#lib/reports.ts';
import { setBanned } from '#lib/server/admin.ts';
import { db } from '#lib/server/db/index.ts';
import {
	conversation,
	message,
	repairRequest,
	report,
	review,
	serviceListing,
	user
} from '#lib/server/db/schema.ts';
import { DomainError, isUniqueViolation } from '#lib/server/errors.ts';
import { notifySafely } from '#lib/server/notifications.ts';

type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Checks that the target exists and that this user may report it. */
async function checkTarget(reporterId: string, input: ReportInput) {
	const { targetType, targetId } = input;
	if (targetType === 'request') {
		const [r] = await db
			.select({ owner: repairRequest.customerId })
			.from(repairRequest)
			.where(eq(repairRequest.id, targetId));
		if (!r) throw new DomainError('Anfrage nicht gefunden.');
		if (r.owner === reporterId) throw new DomainError('Das ist deine eigene Anfrage.');
	} else if (targetType === 'user') {
		if (targetId === reporterId) throw new DomainError('Du kannst dich nicht selbst melden.');
		const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, targetId));
		if (!u) throw new DomainError('Nutzer nicht gefunden.');
	} else if (targetType === 'review') {
		const [r] = await db
			.select({ author: review.authorId })
			.from(review)
			.where(and(eq(review.id, targetId), isNull(review.removedAt)));
		if (!r) throw new DomainError('Bewertung nicht gefunden.');
		if (r.author === reporterId) throw new DomainError('Das ist deine eigene Bewertung.');
	} else if (targetType === 'listing') {
		const [l] = await db
			.select({ owner: serviceListing.repairerId })
			.from(serviceListing)
			.where(eq(serviceListing.id, targetId));
		if (!l) throw new DomainError('Leistung nicht gefunden.');
		if (l.owner === reporterId) throw new DomainError('Das ist deine eigene Leistung.');
	} else {
		// Only the other participant of the chat can report a message.
		const [m] = await db
			.select({ sender: message.senderId })
			.from(message)
			.innerJoin(conversation, eq(message.conversationId, conversation.id))
			.where(
				and(
					eq(message.id, targetId),
					or(eq(conversation.customerId, reporterId), eq(conversation.repairerId, reporterId))
				)
			);
		if (!m) throw new DomainError('Nachricht nicht gefunden.');
		if (m.sender === reporterId) throw new DomainError('Das ist deine eigene Nachricht.');
	}
}

export async function createReport(reporterId: string, input: ReportInput) {
	await checkTarget(reporterId, input);
	try {
		await db.insert(report).values({
			reporterId,
			targetType: input.targetType,
			targetId: input.targetId,
			reason: input.reason,
			details: input.details || null
		});
	} catch (e) {
		if (isUniqueViolation(e)) {
			throw new DomainError('Du hast das schon gemeldet. Wir sehen es uns an.');
		}
		throw e;
	}
}

/** A chat message that looked like contact details before booking goes into the queue too. */
export async function createSystemReport(executor: Db, messageId: string) {
	await executor
		.insert(report)
		.values({
			reporterId: null,
			targetType: 'message',
			targetId: messageId,
			reason: 'contact',
			details: 'Automatisch: sieht nach Kontaktdaten vor der Buchung aus.'
		})
		.onConflictDoNothing();
}

export async function countOpenReports() {
	const [row] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(report)
		.where(eq(report.status, 'open'));
	return row.n;
}

export type QueueEntry = Awaited<ReturnType<typeof listReports>>[number];

/**
 * The queue with what the admin needs to decide: a short view of the target, a link, and who
 * would be banned. Targets may be gone by now (deleted request, wiped user).
 */
export async function listReports(view: 'open' | 'done') {
	const reporter = sql`reporter`;
	const rows = await db
		.select({
			id: report.id,
			targetType: report.targetType,
			targetId: report.targetId,
			reason: report.reason,
			details: report.details,
			status: report.status,
			resolutionAction: report.resolutionAction,
			resolutionNote: report.resolutionNote,
			resolvedAt: report.resolvedAt,
			createdAt: report.createdAt,
			reporterId: report.reporterId,
			// Outer columns spelled out: in a one-table select Drizzle leaves out table names, so
			// they would be read as the subquery's own.
			reporterName: sql<
				string | null
			>`(select name from ${user} ${reporter} where ${reporter}.id = "report"."reporter_id")`,
			sameTarget: sql<number>`(select count(*)::int from ${report} r2
				where r2.target_type = "report"."target_type" and r2.target_id = "report"."target_id"
				and r2.status = 'open')`
		})
		.from(report)
		.where(view === 'open' ? eq(report.status, 'open') : ne(report.status, 'open'))
		.orderBy(view === 'open' ? report.createdAt : desc(report.resolvedAt))
		.limit(200);

	const ids = (type: string) => rows.filter((r) => r.targetType === type).map((r) => r.targetId);
	const [requests, users, reviews, messages, listings] = await Promise.all([
		ids('request').length
			? db
					.select({
						id: repairRequest.id,
						title: repairRequest.title,
						text: repairRequest.description,
						ownerId: repairRequest.customerId,
						ownerName: user.name,
						hiddenAt: repairRequest.hiddenAt
					})
					.from(repairRequest)
					.innerJoin(user, eq(repairRequest.customerId, user.id))
					.where(inArray(repairRequest.id, ids('request')))
			: [],
		ids('user').length
			? db
					.select({ id: user.id, name: user.name, bannedAt: user.bannedAt })
					.from(user)
					.where(inArray(user.id, ids('user')))
			: [],
		ids('review').length
			? db
					.select({
						id: review.id,
						text: review.text,
						rating: review.rating,
						authorId: review.authorId,
						authorName: user.name,
						subjectId: review.subjectId,
						removedAt: review.removedAt
					})
					.from(review)
					.innerJoin(user, eq(review.authorId, user.id))
					.where(inArray(review.id, ids('review')))
			: [],
		ids('message').length
			? db
					.select({
						id: message.id,
						body: message.body,
						senderId: message.senderId,
						senderName: user.name,
						requestId: conversation.requestId
					})
					.from(message)
					.innerJoin(user, eq(message.senderId, user.id))
					.innerJoin(conversation, eq(message.conversationId, conversation.id))
					.where(inArray(message.id, ids('message')))
			: [],
		ids('listing').length
			? db
					.select({
						id: serviceListing.id,
						title: serviceListing.title,
						text: serviceListing.description,
						ownerId: serviceListing.repairerId,
						ownerName: user.name,
						hiddenAt: serviceListing.hiddenAt
					})
					.from(serviceListing)
					.innerJoin(user, eq(serviceListing.repairerId, user.id))
					.where(inArray(serviceListing.id, ids('listing')))
			: []
	]);
	const bannedIds = new Set(
		(
			await db
				.select({ id: user.id })
				.from(user)
				.where(
					and(
						inArray(user.id, [
							...requests.map((r) => r.ownerId),
							...reviews.map((r) => r.authorId),
							...messages.map((m) => m.senderId),
							...listings.map((l) => l.ownerId),
							'-'
						]),
						isNotNull(user.bannedAt)
					)
				)
		).map((u) => u.id)
	);

	return rows.map((r) => {
		const base = {
			...r,
			reasonLabel: reportReasonLabels[r.reason],
			targetLabel: reportTargetLabels[r.targetType],
			system: r.reporterId === null
		};
		const target = targetView(r.targetType, r.targetId, {
			requests,
			users,
			reviews,
			messages,
			listings,
			bannedIds
		});
		return { ...base, target };
	});
}

type Found = {
	requests: {
		id: string;
		title: string;
		text: string;
		ownerId: string;
		ownerName: string;
		hiddenAt: Date | null;
	}[];
	users: { id: string; name: string; bannedAt: Date | null }[];
	reviews: {
		id: string;
		text: string | null;
		rating: number;
		authorId: string;
		authorName: string;
		subjectId: string;
		removedAt: Date | null;
	}[];
	messages: { id: string; body: string; senderId: string; senderName: string; requestId: string }[];
	listings: Found['requests'];
	bannedIds: Set<string>;
};

/** What the queue shows for one target, and which quick actions make sense. */
function targetView(type: string, id: string, found: Found) {
	const gone = { exists: false as const, title: 'Nicht mehr vorhanden', text: null, href: null };
	if (type === 'request') {
		const r = found.requests.find((x) => x.id === id);
		if (!r) return { ...gone, offender: null, canHide: false };
		return {
			exists: true as const,
			title: r.title,
			text: r.text,
			href: `/anfragen/${r.id}`,
			offender: { id: r.ownerId, name: r.ownerName, banned: found.bannedIds.has(r.ownerId) },
			canHide: !r.hiddenAt,
			hidden: Boolean(r.hiddenAt)
		};
	}
	if (type === 'user') {
		const u = found.users.find((x) => x.id === id);
		if (!u) return { ...gone, offender: null, canHide: false };
		return {
			exists: true as const,
			title: u.name,
			text: null,
			href: `/admin/nutzer/${u.id}`,
			offender: { id: u.id, name: u.name, banned: Boolean(u.bannedAt) },
			canHide: false
		};
	}
	if (type === 'review') {
		const r = found.reviews.find((x) => x.id === id);
		if (!r) return { ...gone, offender: null, canHide: false };
		return {
			exists: true as const,
			title: `${r.rating} Sterne von ${r.authorName}`,
			text: r.text,
			href: `/nutzer/${r.subjectId}`,
			offender: { id: r.authorId, name: r.authorName, banned: found.bannedIds.has(r.authorId) },
			canHide: !r.removedAt,
			hidden: Boolean(r.removedAt)
		};
	}
	if (type === 'listing') {
		const l = found.listings.find((x) => x.id === id);
		if (!l) return { ...gone, offender: null, canHide: false };
		return {
			exists: true as const,
			title: l.title,
			text: l.text,
			href: `/leistungen/${l.id}`,
			offender: { id: l.ownerId, name: l.ownerName, banned: found.bannedIds.has(l.ownerId) },
			canHide: !l.hiddenAt,
			hidden: Boolean(l.hiddenAt)
		};
	}
	const m = found.messages.find((x) => x.id === id);
	if (!m) return { ...gone, offender: null, canHide: false };
	return {
		exists: true as const,
		title: `Nachricht von ${m.senderName}`,
		text: m.body || '📷 Bild',
		href: `/anfragen/${m.requestId}`,
		offender: { id: m.senderId, name: m.senderName, banned: found.bannedIds.has(m.senderId) },
		canHide: false
	};
}

export type ResolveAction = 'hide' | 'ban' | 'resolve' | 'dismiss';

const actionLabels: Record<ResolveAction, string> = {
	hide: 'Ausgeblendet',
	ban: 'Nutzer gesperrt',
	resolve: 'Erledigt',
	dismiss: 'Kein Verstoß'
};

/**
 * Handles a report and every other open report on the same target: hides the request or
 * review, or bans the offender, then closes the reports and tells each reporter.
 */
export async function resolveReport(
	adminId: string,
	reportId: string,
	action: ResolveAction,
	note: string
) {
	const [current] = await db.select().from(report).where(eq(report.id, reportId));
	if (!current || current.status !== 'open') {
		throw new DomainError('Diese Meldung ist schon bearbeitet.');
	}
	const { targetType, targetId } = current;

	if (action === 'hide') {
		if (targetType === 'request') {
			const hidden = await db
				.update(repairRequest)
				.set({ hiddenAt: new Date(), status: 'closed' })
				.where(and(eq(repairRequest.id, targetId), isNull(repairRequest.hiddenAt)))
				.returning({ id: repairRequest.id });
			if (!hidden.length) throw new DomainError('Anfrage nicht gefunden oder schon ausgeblendet.');
		} else if (targetType === 'review') {
			const hidden = await db
				.update(review)
				.set({ removedAt: new Date() })
				.where(and(eq(review.id, targetId), isNull(review.removedAt)))
				.returning({ id: review.id });
			if (!hidden.length) throw new DomainError('Bewertung nicht gefunden oder schon entfernt.');
		} else if (targetType === 'listing') {
			const hidden = await db
				.update(serviceListing)
				.set({ hiddenAt: new Date() })
				.where(and(eq(serviceListing.id, targetId), isNull(serviceListing.hiddenAt)))
				.returning({ id: serviceListing.id });
			if (!hidden.length) throw new DomainError('Leistung nicht gefunden oder schon ausgeblendet.');
		} else {
			throw new DomainError('Das lässt sich nicht ausblenden.');
		}
	} else if (action === 'ban') {
		const offender = await offenderOf(targetType, targetId);
		if (!offender) throw new DomainError('Kein Nutzer zum Sperren gefunden.');
		await setBanned(adminId, offender, true);
	}

	const status = action === 'dismiss' ? ('dismissed' as const) : ('resolved' as const);
	const closed = await db
		.update(report)
		.set({
			status,
			resolutionAction: actionLabels[action],
			resolutionNote: note || null,
			resolvedBy: adminId,
			resolvedAt: new Date()
		})
		.where(
			and(
				eq(report.targetType, targetType),
				eq(report.targetId, targetId),
				eq(report.status, 'open')
			)
		)
		.returning({ id: report.id, reporterId: report.reporterId });

	for (const r of closed) {
		if (!r.reporterId) continue;
		await notifySafely(db, r.reporterId, {
			type: 'report_resolved',
			reportId: r.id,
			targetLabel: reportTargetLabels[targetType],
			actionTaken: action !== 'dismiss',
			note: note || null
		});
	}
	return closed.length;
}

async function offenderOf(type: string, id: string): Promise<string | null> {
	if (type === 'user') return id;
	if (type === 'request') {
		const [r] = await db
			.select({ id: repairRequest.customerId })
			.from(repairRequest)
			.where(eq(repairRequest.id, id));
		return r?.id ?? null;
	}
	if (type === 'review') {
		const [r] = await db.select({ id: review.authorId }).from(review).where(eq(review.id, id));
		return r?.id ?? null;
	}
	if (type === 'listing') {
		const [l] = await db
			.select({ id: serviceListing.repairerId })
			.from(serviceListing)
			.where(eq(serviceListing.id, id));
		return l?.id ?? null;
	}
	const [m] = await db.select({ id: message.senderId }).from(message).where(eq(message.id, id));
	return m?.id ?? null;
}
