// Helpers for the DB tests (`*.db.spec.ts`): an empty database per test and small factories that
// write rows the way the app would. Only for the throwaway database from db-global-setup.ts.
import { describe, inject } from 'vitest';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	category,
	dispute,
	order,
	orderEvent,
	quote,
	repairRequest,
	repairerProfile,
	user
} from '#lib/server/db/schema.ts';
import { commissionCents } from '#lib/money.ts';
import type { OrderStatus } from '#lib/status.ts';

/** `describe`, skipped when no local Postgres is running (see db-global-setup.ts). */
export const describeDb = describe.skipIf(!inject('unitDbUrl'));

const DAY_MS = 24 * 60 * 60 * 1000;
export const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS);

/** Seed tables from the migrations (categories, PLZ) stay; everything else is emptied. */
const SEED_TABLES = new Set(['category', 'plz', 'spatial_ref_sys']);

export async function resetDb() {
	if (!inject('unitDbUrl')) return;
	const rows = await db.execute<{ name: string }>(
		sql`select tablename as name from pg_tables where schemaname = 'public'`
	);
	const tables = rows.map((r) => r.name).filter((t) => !SEED_TABLES.has(t));
	await db.execute(sql.raw(`truncate ${tables.map((t) => `"${t}"`).join(', ')} cascade`));
}

let userCount = 0;

export async function createUser(fields: Partial<typeof user.$inferInsert> = {}) {
	const id = fields.id ?? `unit-user-${++userCount}-${crypto.randomUUID().slice(0, 8)}`;
	const [row] = await db
		.insert(user)
		.values({ name: `Test ${userCount}`, email: `${id}@example.invalid`, ...fields, id })
		.returning();
	return row;
}

/** A repairer with an active Stripe payout account (or the given status). */
export async function createRepairer(
	stripeStatus: (typeof repairerProfile.$inferInsert)['stripeStatus'] = 'active'
) {
	const u = await createUser();
	await db.insert(repairerProfile).values({
		userId: u.id,
		stripeStatus,
		stripeAccountId: stripeStatus === 'none' ? null : `acct_fake_${u.id}`
	});
	return u;
}

let defaultCategoryId: string | undefined;
async function anyCategory() {
	if (!defaultCategoryId) {
		const [c] = await db.select().from(category).orderBy(asc(category.sortOrder)).limit(1);
		defaultCategoryId = c.id;
	}
	return defaultCategoryId;
}

export async function createRequest(
	customerId: string,
	fields: Partial<typeof repairRequest.$inferInsert> = {}
) {
	const [row] = await db
		.insert(repairRequest)
		.values({
			customerId,
			categoryId: await anyCategory(),
			title: 'Kaffeemaschine tropft',
			description: 'Sie tropft unten raus, seit gestern.',
			handoverModes: ['shipping', 'dropoff'],
			plz: '10115',
			city: 'Berlin',
			expiresAt: daysFromNow(30),
			...fields
		})
		.returning();
	return row;
}

export async function createQuote(
	requestId: string,
	repairerId: string,
	fields: Partial<typeof quote.$inferInsert> = {}
) {
	const [row] = await db
		.insert(quote)
		.values({
			requestId,
			repairerId,
			priceCents: 5000,
			estimatedDays: 3,
			handoverMode: 'shipping',
			message: 'Mache ich gern.',
			validUntil: daysFromNow(7),
			...fields
		})
		.returning();
	return row;
}

/**
 * An order in the given status with everything around it (customer, repairer with an active
 * payout account, request, accepted quote). Paid statuses get a Stripe payment intent.
 */
export async function createOrder(
	status: OrderStatus,
	opts: {
		priceCents?: number;
		commissionRateBp?: number;
		repairerStripeStatus?: (typeof repairerProfile.$inferInsert)['stripeStatus'];
		fields?: Partial<typeof order.$inferInsert>;
	} = {}
) {
	const customer = await createUser();
	const repairer = await createRepairer(opts.repairerStripeStatus ?? 'active');
	const request = await createRequest(customer.id, { status: 'assigned' });
	const priceCents = opts.priceCents ?? 5000;
	const rate = opts.commissionRateBp ?? 300;
	const q = await createQuote(request.id, repairer.id, { priceCents, status: 'accepted' });
	const commission = commissionCents(priceCents, rate);
	const unpaid = status === 'awaiting_payment';
	const [row] = await db
		.insert(order)
		.values({
			requestId: request.id,
			quoteId: q.id,
			customerId: customer.id,
			repairerId: repairer.id,
			priceCents,
			commissionRateBp: rate,
			commissionCents: commission,
			payoutCents: priceCents - commission,
			handoverMode: 'shipping',
			status,
			...(unpaid ? {} : { paidAt: new Date(), stripePaymentIntentId: `pi_fake_${q.id}` }),
			...opts.fields
		})
		.returning();
	return { order: row, customer, repairer, request, quote: q };
}

export async function getOrder(id: string) {
	const [row] = await db.select().from(order).where(eq(order.id, id));
	return row;
}

export async function getRequestRow(id: string) {
	const [row] = await db.select().from(repairRequest).where(eq(repairRequest.id, id));
	return row;
}

export async function getQuoteRow(id: string) {
	const [row] = await db.select().from(quote).where(eq(quote.id, id));
	return row;
}

export async function getDispute(id: string) {
	const [row] = await db.select().from(dispute).where(eq(dispute.id, id));
	return row;
}

export async function eventsOf(orderId: string) {
	return db
		.select()
		.from(orderEvent)
		.where(eq(orderEvent.orderId, orderId))
		.orderBy(asc(orderEvent.createdAt), asc(orderEvent.id));
}
