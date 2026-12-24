import { beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { adminLog, notification, order, quote, repairerProfile } from '#lib/server/db/schema.ts';
import {
	AUTO_CONFIRM_REMINDER_DAYS,
	describeMaintenance,
	MAINTENANCE_ACTION,
	ORPHAN_MAX_DELETES,
	runMaintenance,
	type MaintenanceResult
} from '#lib/server/maintenance.ts';
import { UNPAID_ORDER_HOURS } from '#lib/server/orders.ts';
import { stripeFake } from '../../test/fake-payments.ts';
import {
	createOrder,
	createQuote,
	createRepairer,
	createRequest,
	createUser,
	daysFromNow,
	describeDb,
	getOrder,
	getQuoteRow,
	getRequestRow,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

const HOUR = 60 * 60 * 1000;
const hoursFromNow = (h: number) => new Date(Date.now() + h * HOUR);
const nothing: MaintenanceResult = {
	requestsExpired: 0,
	quotesExpired: 0,
	ordersCancelled: 0,
	ordersConfirmed: 0,
	remindersSent: 0,
	payoutsSent: 0,
	orphansFound: 0,
	orphansDeleted: 0,
	emailsSent: 0,
	errors: 0
};

describeDb('runMaintenance', () => {
	it('does nothing on an empty database and logs only a manual run', async () => {
		expect(await runMaintenance()).toEqual(nothing);
		expect(await db.select().from(adminLog)).toHaveLength(0);
		const admin = await createUser();
		await runMaintenance(admin.id);
		const [log] = await db.select().from(adminLog);
		expect(log).toMatchObject({ actorId: admin.id, action: MAINTENANCE_ACTION, target: 'Manuell' });
	});

	it('expires requests and quotes whose date passed, and leaves the rest', async () => {
		const customer = await createUser();
		const due = await createRequest(customer.id, { expiresAt: hoursFromNow(-1) });
		const live = await createRequest(customer.id, { expiresAt: hoursFromNow(1) });
		const assigned = await createRequest(customer.id, {
			status: 'assigned',
			expiresAt: hoursFromNow(-1)
		});
		const repairer = await createRepairer();
		const oldQuote = await createQuote(live.id, repairer.id, { validUntil: hoursFromNow(-1) });
		const newQuote = await createQuote(live.id, (await createRepairer()).id);
		const acceptedOld = await createQuote(assigned.id, repairer.id, {
			status: 'accepted',
			validUntil: hoursFromNow(-1)
		});

		const result = await runMaintenance();
		expect(result).toMatchObject({ requestsExpired: 1, quotesExpired: 1, errors: 0 });
		expect((await getRequestRow(due.id)).status).toBe('expired');
		expect((await getRequestRow(live.id)).status).toBe('open');
		expect((await getRequestRow(assigned.id)).status).toBe('assigned');
		expect((await getQuoteRow(oldQuote.id)).status).toBe('expired');
		expect((await getQuoteRow(newQuote.id)).status).toBe('pending');
		expect((await getQuoteRow(acceptedOld.id)).status).toBe('accepted');
		// The cron run changed something, so it is logged.
		const [log] = await db.select().from(adminLog);
		expect(log).toMatchObject({ actorId: null, target: 'Täglicher Cron-Job' });
	});

	it(`cancels orders unpaid for ${UNPAID_ORDER_HOURS} hours, not younger ones`, async () => {
		const old = await createOrder('awaiting_payment', {
			fields: { createdAt: hoursFromNow(-UNPAID_ORDER_HOURS - 0.1) }
		});
		const young = await createOrder('awaiting_payment', {
			fields: { createdAt: hoursFromNow(-UNPAID_ORDER_HOURS + 0.1) }
		});
		expect((await runMaintenance()).ordersCancelled).toBe(1);
		expect((await getOrder(old.order.id)).status).toBe('cancelled');
		expect((await getOrder(young.order.id)).status).toBe('awaiting_payment');
	});

	it('auto-confirms due orders and pays the repairer, once over two runs', async () => {
		const due = await createOrder('repaired', { fields: { autoConfirmAt: hoursFromNow(-1) } });
		const later = await createOrder('repaired', { fields: { autoConfirmAt: daysFromNow(5) } });
		expect((await runMaintenance()).ordersConfirmed).toBe(1);
		expect((await getOrder(due.order.id)).status).toBe('completed');
		expect((await getOrder(later.order.id)).status).toBe('repaired');
		expect(stripeFake.transfers).toHaveLength(1);

		expect((await runMaintenance()).ordersConfirmed).toBe(0);
		expect(stripeFake.transfers).toHaveLength(1);
	});

	it(`reminds the customer once within ${AUTO_CONFIRM_REMINDER_DAYS} days before auto-confirm`, async () => {
		const soon = await createOrder('repaired', { fields: { autoConfirmAt: daysFromNow(1.5) } });
		await createOrder('repaired', { fields: { autoConfirmAt: daysFromNow(2.5) } });
		expect((await runMaintenance()).remindersSent).toBe(1);
		expect((await runMaintenance()).remindersSent).toBe(0);
		const types = await db
			.select({ type: notification.type })
			.from(notification)
			.where(eq(notification.userId, soon.customer.id));
		expect(types.filter((n) => n.type === 'auto_confirm_reminder')).toHaveLength(1);
	});

	it('retries failed payouts only for repairers with an active payout account', async () => {
		const failed = await createOrder('completed');
		const waiting = await createOrder('completed', { repairerStripeStatus: 'pending' });
		const paidOut = await createOrder('completed', { fields: { stripeTransferId: 'tr_done' } });
		expect((await runMaintenance()).payoutsSent).toBe(1);
		expect(stripeFake.transfers.map((t) => t.orderId)).toEqual([failed.order.id]);
		expect((await getOrder(failed.order.id)).stripeTransferId).toBe(stripeFake.transfers[0].id);
		expect((await getOrder(waiting.order.id)).stripeTransferId).toBeNull();
		expect((await getOrder(paidOut.order.id)).stripeTransferId).toBe('tr_done');

		// Once onboarding is done, the next run sends the held one.
		await db
			.update(repairerProfile)
			.set({ stripeStatus: 'active' })
			.where(eq(repairerProfile.userId, waiting.repairer.id));
		expect((await runMaintenance()).payoutsSent).toBe(1);
		expect((await runMaintenance()).payoutsSent).toBe(0);
	});

	it('counts a failing step as an error and carries on with the others', async () => {
		const failing = await createOrder('completed');
		const ok = await createOrder('completed');
		vi.spyOn(console, 'error').mockImplementation(() => {});
		// The first transfer call fails, the second goes through.
		stripeFake.failNext.transfer = true;
		const result = await runMaintenance();
		expect(result).toMatchObject({ payoutsSent: 1, errors: 1 });
		expect(stripeFake.transfers).toHaveLength(1);
		const paid = [failing, ok].filter((o) => o.order.id === stripeFake.transfers[0].orderId).length;
		expect(paid).toBe(1);
		expect((await runMaintenance()).payoutsSent).toBe(1);
	});

	it('only touches each kind of row once even when nothing else is due', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id, { expiresAt: hoursFromNow(-1) });
		await createQuote(r.id, (await createRepairer()).id, { validUntil: hoursFromNow(-1) });
		expect(await runMaintenance()).toMatchObject({ requestsExpired: 1, quotesExpired: 1 });
		expect(await runMaintenance()).toMatchObject({ requestsExpired: 0, quotesExpired: 0 });
		// An expired request keeps its quote rows.
		expect(await db.select().from(quote).where(eq(quote.requestId, r.id))).toHaveLength(1);
		expect(await db.select().from(order)).toHaveLength(0);
	});
});

it('describes a run in one German line with singular and plural', () => {
	expect(describeMaintenance(nothing)).toBe('Nichts zu tun.');
	expect(
		describeMaintenance({ ...nothing, requestsExpired: 1, ordersConfirmed: 2, errors: 1 })
	).toBe('1 Anfrage abgelaufen · 2 Aufträge automatisch bestätigt · 1 Fehler (siehe Server-Logs)');
	expect(
		describeMaintenance({
			...nothing,
			orphansFound: ORPHAN_MAX_DELETES + 7,
			orphansDeleted: ORPHAN_MAX_DELETES
		})
	).toBe(
		`${ORPHAN_MAX_DELETES} verwaiste Dateien gelöscht · 7 weitere verwaiste Dateien beim nächsten Lauf`
	);
});
