import { beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { notification, order, repairerProfile, review } from '#lib/server/db/schema.ts';
import {
	createReview,
	getOrderReviews,
	getRatingSummary,
	listReviewsAbout,
	needsReviewSql,
	removeReview,
	repairerRatingColumns,
	REVIEW_WINDOW_DAYS
} from '#lib/server/reviews.ts';
import { listOrdersForUser } from '#lib/server/orders.ts';
import { createOrder, daysFromNow, describeDb, resetDb } from '../../test/db.ts';

beforeEach(resetDb);

/** A completed order, finished `daysAgo` days ago. */
async function completedOrder(daysAgo = 1) {
	return createOrder('completed', { fields: { completedAt: daysFromNow(-daysAgo) } });
}

const reviewsOf = (orderId: string) => db.select().from(review).where(eq(review.orderId, orderId));

describeDb('createReview', () => {
	it('lets each side review once, in its own direction, and tells the other side', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		await createReview(o.id, customer.id, { rating: 5, text: 'Super' });
		await createReview(o.id, repairer.id, { rating: 4, text: '' });
		const rows = await reviewsOf(o.id);
		expect(rows.map((r) => [r.direction, r.subjectId, r.rating, r.text]).sort()).toEqual(
			[
				['customer_to_repairer', repairer.id, 5, 'Super'],
				// An empty text is stored as no text.
				['repairer_to_customer', customer.id, 4, null]
			].sort()
		);
		const toRepairer = await db
			.select()
			.from(notification)
			.where(eq(notification.userId, repairer.id));
		expect(toRepairer.map((n) => n.type)).toContain('new_review');

		await expect(createReview(o.id, customer.id, { rating: 1 })).rejects.toThrow('schon bewertet');
	});

	it('keeps the first review hidden until the second one publishes both', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		await createReview(o.id, customer.id, { rating: 5 });
		expect((await reviewsOf(o.id))[0].publishedAt).toBeNull();
		const forRepairer = await getOrderReviews(o.id, repairer.id, o.completedAt);
		expect(forRepairer.other).toBeNull();
		expect(forRepairer.otherIsHidden).toBe(true);
		expect(forRepairer.canReview).toBe(true);

		await createReview(o.id, repairer.id, { rating: 3 });
		const rows = await reviewsOf(o.id);
		expect(rows.every((r) => r.publishedAt)).toBe(true);
		const after = await getOrderReviews(o.id, repairer.id, o.completedAt);
		expect(after.other?.rating).toBe(5);
		expect(after.own?.rating).toBe(3);
		expect(after.canReview).toBe(false);
	});

	it('publishes both when two reviews arrive at the same time', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		await Promise.all([
			createReview(o.id, customer.id, { rating: 5 }),
			createReview(o.id, repairer.id, { rating: 4 })
		]);
		expect((await reviewsOf(o.id)).every((r) => r.publishedAt)).toBe(true);
	});

	it(`closes ${REVIEW_WINDOW_DAYS} days after completion, at the exact moment`, async () => {
		const completedAt = new Date('2026-12-01T10:00:00Z');
		const { order: o, customer } = await createOrder('completed', { fields: { completedAt } });
		const end = new Date('2026-12-15T10:00:00Z');
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(end);
		await expect(createReview(o.id, customer.id, { rating: 5 })).rejects.toThrow('vorbei');
		vi.setSystemTime(end.getTime() - 1000);
		await expect(createReview(o.id, customer.id, { rating: 5 })).resolves.toBeUndefined();
	});

	it('is only for the two parties of a completed order', async () => {
		const open = await createOrder('repaired');
		await expect(createReview(open.order.id, open.customer.id, { rating: 5 })).rejects.toThrow(
			'erst, wenn der Auftrag abgeschlossen'
		);
		const { order: o } = await completedOrder();
		await expect(createReview(o.id, open.customer.id, { rating: 5 })).rejects.toThrow(
			'Auftrag nicht gefunden.'
		);
	});
});

describeDb('visibility when reading', () => {
	it('shows a lone review once the window is over, without any cron job', async () => {
		const { order: o, customer, repairer } = await completedOrder(3);
		await createReview(o.id, customer.id, { rating: 4 });
		expect((await getRatingSummary(repairer.id)).asRepairer).toEqual({ average: null, count: 0 });

		await db
			.update(order)
			.set({ completedAt: daysFromNow(-REVIEW_WINDOW_DAYS - 0.01) })
			.where(eq(order.id, o.id));
		expect((await getRatingSummary(repairer.id)).asRepairer).toEqual({ average: 4, count: 1 });
		expect(await listReviewsAbout(repairer.id)).toHaveLength(1);
		const forRepairer = await getOrderReviews(o.id, repairer.id, daysFromNow(-15));
		expect(forRepairer.other?.rating).toBe(4);
		expect(forRepairer.canReview).toBe(false);
	});

	it('hides a removed review everywhere, and removing twice fails', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		await createReview(o.id, customer.id, { rating: 1 });
		await createReview(o.id, repairer.id, { rating: 5 });
		const [r] = (await reviewsOf(o.id)).filter((r) => r.authorId === customer.id);
		await removeReview(r.id);
		expect((await getRatingSummary(repairer.id)).asRepairer.count).toBe(0);
		expect(await listReviewsAbout(repairer.id)).toHaveLength(0);
		const forRepairer = await getOrderReviews(o.id, repairer.id, o.completedAt);
		expect(forRepairer.other).toBeNull();
		// Removed is not "hidden until the other side reviews".
		expect(forRepairer.otherIsHidden).toBe(false);
		await expect(removeReview(r.id)).rejects.toThrow('nicht gefunden');
	});

	it('averages per role and filters the list by direction', async () => {
		const a = await completedOrder();
		const b = await completedOrder();
		// Both orders went to the same repairer.
		await db.update(order).set({ repairerId: a.repairer.id }).where(eq(order.id, b.order.id));
		for (const [o, rating] of [
			[a, 5],
			[b, 2]
		] as const) {
			await createReview(o.order.id, o.customer.id, { rating });
			await createReview(o.order.id, a.repairer.id, { rating: 4 });
		}
		const summary = await getRatingSummary(a.repairer.id);
		expect(summary.asRepairer).toEqual({ average: 3.5, count: 2 });
		expect(summary.asCustomer).toEqual({ average: null, count: 0 });
		expect(await listReviewsAbout(a.repairer.id, { direction: 'repairer_to_customer' })).toEqual(
			[]
		);
		expect(
			await listReviewsAbout(a.customer.id, { direction: 'repairer_to_customer' })
		).toHaveLength(1);

		const cols = repairerRatingColumns(repairerProfile.userId);
		const [row] = await db
			.select(cols)
			.from(repairerProfile)
			.where(eq(repairerProfile.userId, a.repairer.id));
		expect(row).toEqual({ ratingAverage: 3.5, ratingCount: 2 });
	});

	it('flags orders that still need the user’s review', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		const needs = async (userId: string) => {
			const [row] = await db
				.select({ needs: needsReviewSql(userId) })
				.from(order)
				.where(eq(order.id, o.id));
			return row.needs;
		};
		expect(await needs(customer.id)).toBe(true);
		await createReview(o.id, customer.id, { rating: 5 });
		expect(await needs(customer.id)).toBe(false);
		expect(await needs(repairer.id)).toBe(true);
		await db
			.update(order)
			.set({ completedAt: daysFromNow(-REVIEW_WINDOW_DAYS - 1) })
			.where(eq(order.id, o.id));
		expect(await needs(repairer.id)).toBe(false);
	});

	it('shows the hint in the order list until the user reviewed', async () => {
		const { order: o, customer, repairer } = await completedOrder();
		await createReview(o.id, customer.id, { rating: 5 });
		const [forCustomer] = await listOrdersForUser(customer.id);
		const [forRepairer] = await listOrdersForUser(repairer.id);
		expect(forCustomer).toMatchObject({ id: o.id, needsReview: false, role: 'customer' });
		expect(forRepairer).toMatchObject({ id: o.id, needsReview: true, role: 'repairer' });
	});
});
