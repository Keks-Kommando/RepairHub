// Swiping through requests (#62) and the Merkliste (#63). A repairer saves a request ("Merken")
// to quote on later, or hides it ("Weg") from their own swipe stack. Neither is visible to the
// customer. Quotes from the Merkliste go through the normal `createQuote` (same rules, rate limit
// and notifications), one by one, each with its own result.
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	category,
	hiddenRequest,
	repairRequest,
	requestImage,
	savedRequest,
	user
} from '#lib/server/db/schema.ts';
import { DomainError } from '#lib/server/errors.ts';
import { createQuote } from '#lib/server/quotes.ts';
import { thumbUrl } from '#lib/server/storage.ts';
import { canQuoteOnRequest } from '#lib/request-visibility.ts';
import type { BatchResult, ParsedBatchItem } from '#lib/batch-quotes.ts';

/** Throws unless the user may see and quote on the request right now (open, not their own). */
async function assertQuotable(userId: string, requestId: string) {
	const [request] = await db
		.select({
			customerId: repairRequest.customerId,
			visibility: repairRequest.visibility,
			targetRepairerId: repairRequest.targetRepairerId,
			hiddenAt: repairRequest.hiddenAt,
			status: repairRequest.status,
			expiresAt: repairRequest.expiresAt,
			customerBanned: sql<boolean>`${user.bannedAt} is not null`
		})
		.from(repairRequest)
		.innerJoin(user, eq(repairRequest.customerId, user.id))
		.where(eq(repairRequest.id, requestId));
	// Not found, someone else's direct request and hidden all look the same: no leak.
	if (!request || request.customerBanned || !canQuoteOnRequest(request, userId)) {
		if (request?.customerId === userId) {
			throw new DomainError('Deine eigene Anfrage kannst du nicht merken.');
		}
		throw new DomainError('Anfrage nicht gefunden.');
	}
	if (request.status !== 'open' || request.expiresAt <= new Date()) {
		throw new DomainError('Diese Anfrage nimmt keine Angebote mehr an.');
	}
}

/** "Merken": onto the Merkliste (and out of the hidden ones, if it was hidden). */
export async function saveRequest(userId: string, requestId: string) {
	await assertQuotable(userId, requestId);
	await db.transaction(async (tx) => {
		await tx
			.delete(hiddenRequest)
			.where(and(eq(hiddenRequest.userId, userId), eq(hiddenRequest.requestId, requestId)));
		await tx.insert(savedRequest).values({ userId, requestId }).onConflictDoNothing();
	});
}

export async function unsaveRequest(userId: string, requestId: string) {
	await db
		.delete(savedRequest)
		.where(and(eq(savedRequest.userId, userId), eq(savedRequest.requestId, requestId)));
}

/**
 * "Weg": hidden from this user's swipe stack (and off the Merkliste). Hiding needs no checks
 * beyond a real request id: it only ever affects the user's own view.
 */
export async function hideRequest(userId: string, requestId: string) {
	const [exists] = await db
		.select({ id: repairRequest.id })
		.from(repairRequest)
		.where(eq(repairRequest.id, requestId));
	if (!exists) throw new DomainError('Anfrage nicht gefunden.');
	await db.transaction(async (tx) => {
		await tx
			.delete(savedRequest)
			.where(and(eq(savedRequest.userId, userId), eq(savedRequest.requestId, requestId)));
		await tx.insert(hiddenRequest).values({ userId, requestId }).onConflictDoNothing();
	});
}

/** Undo of "Weg". */
export async function unhideRequest(userId: string, requestId: string) {
	await db
		.delete(hiddenRequest)
		.where(and(eq(hiddenRequest.userId, userId), eq(hiddenRequest.requestId, requestId)));
}

/**
 * The Merkliste, newest saved first. Requests that closed, expired, were hidden by an admin or
 * already got a quote from this user stay on it with `quotable: false`, so the user sees why
 * they can't send one and can remove them.
 */
export async function listSavedRequests(userId: string) {
	const rows = await db
		.select({
			id: repairRequest.id,
			title: repairRequest.title,
			plz: repairRequest.plz,
			city: repairRequest.city,
			budgetCents: repairRequest.budgetCents,
			handoverModes: repairRequest.handoverModes,
			createdAt: repairRequest.createdAt,
			categoryName: category.name,
			savedAt: savedRequest.createdAt,
			quotable: sql<boolean>`(
				${repairRequest.status} = 'open' and ${repairRequest.expiresAt} > now()
				and ${repairRequest.hiddenAt} is null and ${user.bannedAt} is null
			)`,
			hasOpenQuote: sql<boolean>`exists (
				select 1 from quote q where q.request_id = ${repairRequest.id}
				and q.repairer_id = ${userId} and q.status = 'pending' and q.valid_until > now()
			)`,
			coverPath: sql<string | null>`(
				select ${requestImage.storagePath} from ${requestImage}
				where ${requestImage.requestId} = ${repairRequest.id}
				order by ${requestImage.sortOrder} limit 1
			)`,
			coverHasThumb: sql<boolean>`coalesce((
				select ${requestImage.hasThumb} from ${requestImage}
				where ${requestImage.requestId} = ${repairRequest.id}
				order by ${requestImage.sortOrder} limit 1
			), false)`
		})
		.from(savedRequest)
		.innerJoin(repairRequest, eq(savedRequest.requestId, repairRequest.id))
		.innerJoin(category, eq(repairRequest.categoryId, category.id))
		.innerJoin(user, eq(repairRequest.customerId, user.id))
		.where(eq(savedRequest.userId, userId))
		.orderBy(desc(savedRequest.createdAt), asc(repairRequest.id));
	return rows.map(({ coverPath, coverHasThumb, ...r }) => ({
		...r,
		coverUrl: coverPath ? thumbUrl(coverPath, coverHasThumb) : null
	}));
}

/** For the data export (#16). */
export async function exportSavedAndHidden(userId: string) {
	const [saved, hidden] = await Promise.all([
		db
			.select({ title: repairRequest.title, am: savedRequest.createdAt })
			.from(savedRequest)
			.innerJoin(repairRequest, eq(savedRequest.requestId, repairRequest.id))
			.where(eq(savedRequest.userId, userId))
			.orderBy(asc(savedRequest.createdAt)),
		db
			.select({ title: repairRequest.title, am: hiddenRequest.createdAt })
			.from(hiddenRequest)
			.innerJoin(repairRequest, eq(hiddenRequest.requestId, repairRequest.id))
			.where(eq(hiddenRequest.userId, userId))
			.orderBy(asc(hiddenRequest.createdAt))
	]);
	return {
		merkliste: saved.map((s) => ({ anfrage: s.title, gemerktAm: s.am })),
		ausgeblendet: hidden.map((h) => ({ anfrage: h.title, ausgeblendetAm: h.am }))
	};
}

/**
 * Sends the quotes of a Merkliste batch one after the other. Invalid ones aren't sent; each
 * valid one counts against the quote rate limit (`limit`, throws when used up) and runs
 * through `createQuote`. A sent quote takes its request off the Merkliste. Errors of one quote
 * don't stop the others; anything that isn't a DomainError is a real bug and is rethrown.
 */
export async function sendBatchQuotes(
	userId: string,
	items: ParsedBatchItem[],
	limit: () => Promise<void>
): Promise<BatchResult[]> {
	const results: BatchResult[] = [];
	for (const item of items) {
		if (!item.ok) {
			results.push({
				requestId: item.requestId,
				status: 'invalid',
				values: item.values,
				errors: item.errors
			});
			continue;
		}
		try {
			await limit();
			await createQuote(userId, item.requestId, item.input);
		} catch (e) {
			if (!(e instanceof DomainError)) throw e;
			results.push({
				requestId: item.requestId,
				status: 'error',
				values: item.values,
				message: e.message
			});
			continue;
		}
		await unsaveRequest(userId, item.requestId);
		results.push({ requestId: item.requestId, status: 'sent' });
	}
	return results;
}

/**
 * For the Merkliste entry in the main nav, on every page (one query, loaded in the layout):
 * how many saved requests are still open for this user to quote on (open, unexpired, not hidden
 * by an admin, customer not banned, no pending quote of theirs yet), and whether to show the
 * entry at all. It shows for repairers (a repairer profile, for payouts or the public page, or
 * any quote sent) and for anyone who has something saved, so a Merkliste is never out of reach.
 */
export async function merklisteNav(userId: string): Promise<{ show: boolean; count: number }> {
	const [row] = await db.execute<{ count: number; saved_any: boolean; is_repairer: boolean }>(sql`
		select
			count(*) filter (
				where ${repairRequest.status} = 'open' and ${repairRequest.expiresAt} > now()
				and ${repairRequest.hiddenAt} is null and ${user.bannedAt} is null
				and not exists (
					select 1 from quote q where q.request_id = ${repairRequest.id}
					and q.repairer_id = ${userId} and q.status = 'pending' and q.valid_until > now()
				)
			)::int as count,
			count(*) > 0 as saved_any,
			(
				exists (select 1 from repairer_profile p where p.user_id = ${userId})
				or exists (select 1 from quote q where q.repairer_id = ${userId})
			) as is_repairer
		from ${savedRequest}
		join ${repairRequest} on ${repairRequest.id} = ${savedRequest.requestId}
		join ${user} on ${user.id} = ${repairRequest.customerId}
		where ${savedRequest.userId} = ${userId}
	`);
	return { show: Boolean(row?.is_repairer || row?.saved_any), count: Number(row?.count ?? 0) };
}
