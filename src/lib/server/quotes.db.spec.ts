// Characterisation tests for quotes.ts as it is now (the listings work changes this file).
import { beforeEach, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { conversation, notification, quote, user } from '#lib/server/db/schema.ts';
import type { QuoteInput } from '#lib/schemas/quote.ts';
import {
	createQuote,
	getLatestOwnQuote,
	listOwnQuotes,
	listQuotesForRequest,
	withdrawQuote
} from '#lib/server/quotes.ts';
import { acceptQuote, cancelOrder } from '#lib/server/orders.ts';
import {
	createQuote as insertQuote,
	createRepairer,
	createRequest,
	createUser,
	daysFromNow,
	describeDb,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

const input: QuoteInput = {
	price: 4999,
	estimatedDays: 3,
	handoverMode: 'shipping',
	includesReturnShipping: true,
	message: 'Ich tausche die Dichtung.',
	partsNote: ''
};

async function openRequest(fields: Parameters<typeof createRequest>[1] = {}) {
	const customer = await createUser();
	const request = await createRequest(customer.id, fields);
	return { customer, request };
}

const quotesOn = (requestId: string) =>
	db.select().from(quote).where(eq(quote.requestId, requestId));

describeDb('createQuote', () => {
	it('stores the quote valid for 7 days, opens the chat and tells the customer', async () => {
		const { customer, request } = await openRequest();
		const repairer = await createRepairer();
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-01T10:00:00Z'));
		await createQuote(repairer.id, request.id, input);
		vi.useRealTimers();
		const [q] = await quotesOn(request.id);
		expect(q).toMatchObject({
			repairerId: repairer.id,
			priceCents: 4999,
			status: 'pending',
			partsNote: null,
			validUntil: new Date('2026-12-08T10:00:00Z')
		});
		const chats = await db
			.select()
			.from(conversation)
			.where(and(eq(conversation.requestId, request.id), eq(conversation.repairerId, repairer.id)));
		expect(chats).toHaveLength(1);
		const [n] = await db.select().from(notification).where(eq(notification.userId, customer.id));
		expect(n.type).toBe('new_quote');
	});

	it('allows one open quote per repairer and request', async () => {
		const { request } = await openRequest();
		const repairer = await createRepairer();
		await createQuote(repairer.id, request.id, input);
		await expect(createQuote(repairer.id, request.id, input)).rejects.toThrow(
			'bereits ein offenes Angebot'
		);
		// After withdrawing, a new one is possible.
		const [q] = await quotesOn(request.id);
		await withdrawQuote(repairer.id, q.id);
		await expect(createQuote(repairer.id, request.id, input)).resolves.toBeUndefined();
	});

	it('allows a new quote once the last one ran out, before the nightly job marked it', async () => {
		const { request } = await openRequest();
		const repairer = await createRepairer();
		const old = await insertQuote(request.id, repairer.id, { validUntil: daysFromNow(-0.001) });
		await createQuote(repairer.id, request.id, input);
		const statuses = new Map((await quotesOn(request.id)).map((q) => [q.id, q.status]));
		expect(statuses.size).toBe(2);
		expect(statuses.get(old.id)).toBe('expired');
	});

	it('refuses own, expired, taken and banned customers’ requests, and other handover modes', async () => {
		const repairer = await createRepairer();
		const own = await createRequest(repairer.id);
		await expect(createQuote(repairer.id, own.id, input)).rejects.toThrow('eigene Anfrage');

		const expired = await openRequest({ expiresAt: daysFromNow(-0.001) });
		await expect(createQuote(repairer.id, expired.request.id, input)).rejects.toThrow(
			'keine Angebote mehr'
		);
		const assigned = await openRequest({ status: 'assigned' });
		await expect(createQuote(repairer.id, assigned.request.id, input)).rejects.toThrow(
			'keine Angebote mehr'
		);
		const banned = await openRequest();
		await db.update(user).set({ bannedAt: new Date() }).where(eq(user.id, banned.customer.id));
		await expect(createQuote(repairer.id, banned.request.id, input)).rejects.toThrow(
			'nicht mehr verfügbar'
		);
		const dropoffOnly = await openRequest({ handoverModes: ['dropoff'] });
		await expect(createQuote(repairer.id, dropoffOnly.request.id, input)).rejects.toThrow(
			'Übergabeart'
		);
		await expect(createQuote(repairer.id, crypto.randomUUID(), input)).rejects.toThrow(
			'nicht gefunden'
		);
	});
});

describeDb('withdrawQuote', () => {
	it('withdraws only own pending quotes', async () => {
		const { request } = await openRequest();
		const repairer = await createRepairer();
		const q = await insertQuote(request.id, repairer.id);
		await expect(withdrawQuote((await createRepairer()).id, q.id)).rejects.toThrow(
			'nicht mehr zurückgezogen'
		);
		await withdrawQuote(repairer.id, q.id);
		await expect(withdrawQuote(repairer.id, q.id)).rejects.toThrow('nicht mehr zurückgezogen');
		const accepted = await insertQuote(request.id, repairer.id, { status: 'accepted' });
		await expect(withdrawQuote(repairer.id, accepted.id)).rejects.toThrow(
			'nicht mehr zurückgezogen'
		);
	});
});

describeDb('listQuotesForRequest (comparison for the customer)', () => {
	it('lists the accepted quote first, then open ones by price, hides withdrawn ones', async () => {
		const { customer, request } = await openRequest();
		const prices = [7000, 5000, 6000, 4000];
		const quotes = [];
		for (const priceCents of prices) {
			quotes.push(await insertQuote(request.id, (await createRepairer()).id, { priceCents }));
		}
		await withdrawQuote(quotes[3].repairerId, quotes[3].id);
		expect((await listQuotesForRequest(request.id)).map((q) => q.priceCents)).toEqual([
			5000, 6000, 7000
		]);

		const orderId = await acceptQuote(customer.id, quotes[0].id);
		const list = await listQuotesForRequest(request.id);
		expect(list.map((q) => [q.priceCents, q.status])).toEqual([
			[7000, 'accepted'],
			[5000, 'rejected'],
			[6000, 'rejected']
		]);
		expect(list[0].orderStatus).toBe('awaiting_payment');

		// After a cancellation the old acceptance goes to the end and the others are open again.
		await cancelOrder(orderId, customer.id);
		expect((await listQuotesForRequest(request.id)).map((q) => q.priceCents)).toEqual([
			5000, 6000, 7000
		]);
	});

	it('shows no distance without a PLZ on the repairer, and no rating without reviews', async () => {
		const { request } = await openRequest();
		await insertQuote(request.id, (await createRepairer()).id);
		const [row] = await listQuotesForRequest(request.id);
		expect(row).toMatchObject({ ratingCount: 0, repairerHasPage: false, repairerBanned: false });
		expect(row.ratingAverage).toBeNull();
		expect(row.distanceKm).toBeNull();
	});
});

describeDb('own quotes', () => {
	it('returns the newest own quote and all own quotes with their order', async () => {
		const { customer, request } = await openRequest();
		const repairer = await createRepairer();
		const old = await insertQuote(request.id, repairer.id, { status: 'withdrawn' });
		await new Promise((r) => setTimeout(r, 5));
		const current = await insertQuote(request.id, repairer.id);
		expect((await getLatestOwnQuote(request.id, repairer.id))?.id).toBe(current.id);
		expect(await getLatestOwnQuote(request.id, (await createRepairer()).id)).toBeNull();

		const orderId = await acceptQuote(customer.id, current.id);
		const own = await listOwnQuotes(repairer.id);
		expect(own.map((q) => q.id)).toEqual([current.id, old.id]);
		expect(own[0]).toMatchObject({ orderId, orderStatus: 'awaiting_payment' });
	});
});
