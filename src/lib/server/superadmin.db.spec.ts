// Account deletion and category deletion, where rows of other tables have to follow.
import { beforeEach, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { category, repairRequest, serviceListing, user } from '#lib/server/db/schema.ts';
import { deleteCategory } from '#lib/server/admin.ts';
import { listOpenRequests } from '#lib/server/requests.ts';
import {
	anonymiseInTx,
	deleteCategoryWithContent,
	updateQuoteAsAdmin
} from '#lib/server/superadmin.ts';
import {
	createOrder,
	createQuote,
	createRepairer,
	createRequest,
	createUser,
	daysFromNow,
	describeDb,
	getQuoteRow,
	getRequestRow,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

describeDb('anonymiseInTx', () => {
	it('closes requests that a cancelled order left open, and their open quotes', async () => {
		const { customer, request } = await createOrder('cancelled');
		await db.update(repairRequest).set({ status: 'open' }).where(eq(repairRequest.id, request.id));
		const pending = await createQuote(request.id, (await createRepairer()).id);
		expect(await listOpenRequests({})).toHaveLength(1);

		await db.transaction((tx) => anonymiseInTx(tx, customer.id));

		expect((await getRequestRow(request.id)).status).toBe('closed');
		expect((await getQuoteRow(pending.id)).status).toBe('rejected');
		expect(await listOpenRequests({})).toHaveLength(0);
	});

	it('hides requests that an earlier account deletion left open', async () => {
		const customer = await createUser();
		await createRequest(customer.id);
		expect(await listOpenRequests({})).toHaveLength(1);
		await db.update(user).set({ deletedAt: new Date() }).where(eq(user.id, customer.id));
		expect(await listOpenRequests({})).toHaveLength(0);
	});

	it('leaves the request of a finished order as it is', async () => {
		const { customer, request } = await createOrder('completed');
		await db.transaction((tx) => anonymiseInTx(tx, customer.id));
		expect((await getRequestRow(request.id)).status).toBe('assigned');
	});
});

describeDb('categories used by service listings', () => {
	// Categories are seed data that resetDb keeps, so each test removes its own again.
	async function categoryWithListing() {
		const slug = `unit-${crypto.randomUUID()}`;
		const [cat] = await db
			.insert(category)
			.values({ name: 'Unit', slug, sortOrder: 9999 })
			.returning();
		const repairer = await createRepairer();
		const [listing] = await db
			.insert(serviceListing)
			.values({
				repairerId: repairer.id,
				categoryId: cat.id,
				title: 'Akku tauschen',
				description: 'Ich tausche den Akku.',
				handoverModes: ['shipping']
			})
			.returning();
		return { cat, listing };
	}

	it('says why the category cannot be deleted', async () => {
		const { cat, listing } = await categoryWithListing();
		await expect(deleteCategory(cat.id)).rejects.toThrow('von Leistungen verwendet');
		const admin = await createUser();
		await expect(deleteCategoryWithContent(admin.id, cat.id, 'delete', null)).rejects.toThrow(
			'Verschieben nach'
		);
		await db.delete(serviceListing).where(eq(serviceListing.id, listing.id));
		await expect(deleteCategory(cat.id)).resolves.toBeUndefined();
	});

	it('moves the listings along with the requests', async () => {
		const { cat, listing } = await categoryWithListing();
		const customer = await createUser();
		const request = await createRequest(customer.id, { categoryId: cat.id });
		const [target] = await db.select().from(category).where(eq(category.slug, 'elektronik'));
		await deleteCategoryWithContent(customer.id, cat.id, 'move', target.id);
		const [moved] = await db.select().from(serviceListing).where(eq(serviceListing.id, listing.id));
		expect(moved.categoryId).toBe(target.id);
		expect((await getRequestRow(request.id)).categoryId).toBe(target.id);
	});
});

describeDb('updateQuoteAsAdmin', () => {
	it('refuses a second open quote of the same repairer with a message', async () => {
		const request = await createRequest((await createUser()).id);
		const repairer = await createRepairer();
		await createQuote(request.id, repairer.id);
		const old = await createQuote(request.id, repairer.id, { status: 'withdrawn' });
		await expect(
			updateQuoteAsAdmin(old.id, {
				priceCents: 5000,
				estimatedDays: 3,
				message: 'x',
				status: 'pending',
				validUntil: daysFromNow(7)
			})
		).rejects.toThrow('anderes offenes Angebot');
	});
});
