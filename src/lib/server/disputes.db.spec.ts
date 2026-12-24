// The server flow of a dispute: open once, decide once, carry it out safely after a Stripe
// failure. The money of a decision (settleDispute) is tested in src/lib/disputes.spec.ts and is
// being changed by the service-fee work, so amounts here come from the stored decision.
import { beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { dispute, order, repairerProfile } from '#lib/server/db/schema.ts';
import {
	addStatement,
	countOpenDisputes,
	decideDispute,
	executeDispute,
	getDisputeForOrder,
	openDispute
} from '#lib/server/disputes.ts';
import { autoConfirmOrder, releasePayout } from '#lib/server/orders.ts';
import { refundPayment, stripeFake, transferPayout } from '../../test/fake-payments.ts';
import {
	createOrder,
	createUser,
	daysFromNow,
	describeDb,
	eventsOf,
	getDispute,
	getOrder,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

const input = { reason: 'damaged', details: 'Kam mit einem Sprung zurück.' } as const;

async function disputed(opts: Parameters<typeof createOrder>[1] = {}) {
	const created = await createOrder('repaired', {
		...opts,
		fields: { autoConfirmAt: daysFromNow(3), ...opts.fields }
	});
	const disputeId = await openDispute(created.order.id, created.customer.id, input);
	const admin = await createUser({ isAdmin: true });
	return { ...created, disputeId, admin };
}

describeDb('openDispute', () => {
	it('stops auto-confirm and payout and remembers the previous status', async () => {
		const { order: o, disputeId } = await disputed();
		const after = await getOrder(o.id);
		expect(after).toMatchObject({ status: 'disputed', autoConfirmAt: null });
		expect(await getDispute(disputeId)).toMatchObject({
			status: 'open',
			previousStatus: 'repaired',
			reason: 'damaged'
		});
		expect(await autoConfirmOrder(o.id)).toBe(false);
		await db
			.update(order)
			.set({ autoConfirmAt: daysFromNow(-1) })
			.where(eq(order.id, o.id));
		expect(await autoConfirmOrder(o.id)).toBe(false);
		expect(await releasePayout(o.id)).toBe(false);
		expect(await countOpenDisputes()).toBe(1);
	});

	it('is only for the customer, only once, and not after completion', async () => {
		const { order: o, customer, repairer } = await createOrder('paid');
		await expect(openDispute(o.id, repairer.id, input)).rejects.toThrow('Auftrag nicht gefunden.');
		await openDispute(o.id, customer.id, input);
		await expect(openDispute(o.id, customer.id, input)).rejects.toThrow('In diesem Status');
		const done = await createOrder('completed');
		await expect(openDispute(done.order.id, done.customer.id, input)).rejects.toThrow(
			'kein Problem mehr melden'
		);
		const unpaid = await createOrder('awaiting_payment');
		await expect(openDispute(unpaid.order.id, unpaid.customer.id, input)).rejects.toThrow(
			'kein Problem mehr melden'
		);
	});
});

describeDb('decideDispute and executeDispute', () => {
	it('refunds in full: one refund tied to the dispute, order refunded, no payout', async () => {
		const { order: o, disputeId, admin } = await disputed();
		await decideDispute(admin.id, disputeId, {
			decision: 'full_refund',
			refundCents: null,
			note: 'Schaden belegt'
		});
		const d = await getDispute(disputeId);
		expect(d).toMatchObject({ status: 'resolved', decision: 'full_refund', payoutCents: 0 });
		expect(d.executedAt).toBeInstanceOf(Date);
		expect(stripeFake.refunds).toHaveLength(1);
		// A full refund goes without an amount, so Stripe refunds whatever is left.
		expect(stripeFake.refunds[0]).toMatchObject({
			paymentIntentId: o.stripePaymentIntentId,
			amountCents: undefined,
			metadata: { dispute_id: disputeId }
		});
		expect(stripeFake.transfers).toHaveLength(0);
		const after = await getOrder(o.id);
		expect(after).toMatchObject({ status: 'refunded', stripeRefundId: stripeFake.refunds[0].id });
		const last = (await eventsOf(o.id)).at(-1)!;
		expect(last).toMatchObject({ fromStatus: 'disputed', toStatus: 'refunded', actorId: admin.id });
	});

	it('partial refund: refunds the stored share and pays the stored rest', async () => {
		const { order: o, disputeId, admin, repairer } = await disputed();
		await decideDispute(admin.id, disputeId, {
			decision: 'partial_refund',
			refundCents: 1234,
			note: ''
		});
		const d = await getDispute(disputeId);
		expect(d.refundCents).toBe(1234);
		expect(stripeFake.refunds.map((r) => r.amountCents)).toEqual([1234]);
		expect(stripeFake.transfers).toEqual([
			expect.objectContaining({
				amountCents: d.payoutCents,
				destination: `acct_fake_${repairer.id}`
			})
		]);
		expect(d.payoutCents! + d.commissionCents! + d.refundCents!).toBe(o.priceCents);
		expect(await getOrder(o.id)).toMatchObject({
			status: 'completed',
			stripeTransferId: stripeFake.transfers[0].id
		});
		// Already paid out: a later payout run does nothing.
		expect(await releasePayout(o.id)).toBe(false);
	});

	it('refuses a partial refund outside 1 cent … price − 1 cent and stores nothing', async () => {
		const { order: o, disputeId, admin } = await disputed();
		for (const refundCents of [0, o.priceCents]) {
			await expect(
				decideDispute(admin.id, disputeId, { decision: 'partial_refund', refundCents, note: '' })
			).rejects.toThrow('Teilerstattung');
		}
		expect((await getDispute(disputeId)).decision).toBeNull();
		expect(stripeFake.refunds).toHaveLength(0);
	});

	it('decides only once', async () => {
		const { disputeId, admin } = await disputed();
		await decideDispute(admin.id, disputeId, { decision: 'payout', refundCents: null, note: '' });
		await expect(
			decideDispute(admin.id, disputeId, { decision: 'full_refund', refundCents: null, note: '' })
		).rejects.toThrow('schon entschieden');
		await expect(executeDispute(disputeId)).rejects.toThrow('schon erledigt');
		expect(stripeFake.refunds).toHaveLength(0);
		expect(stripeFake.transfers).toHaveLength(1);
	});

	it('keeps the decision when Stripe fails; the retry uses the same amounts and refunds once', async () => {
		const { order: o, disputeId, admin } = await disputed();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stripeFake.failNext.transfer = true;
		await expect(
			decideDispute(admin.id, disputeId, { decision: 'split', refundCents: null, note: '' })
		).rejects.toThrow('Erneut ausführen');
		const stored = await getDispute(disputeId);
		// The refund went through and is saved; the transfer failed.
		expect(stored).toMatchObject({ status: 'open', decision: 'split', executionStartedAt: null });
		expect(stored.executionError).toBe('Fake transfer failure');
		expect(stored.stripeRefundId).toBe(stripeFake.refunds[0].id);
		expect((await getOrder(o.id)).status).toBe('disputed');

		await executeDispute(disputeId);
		expect(stripeFake.refunds).toHaveLength(1);
		expect(refundPayment).toHaveBeenCalledTimes(1);
		expect(stripeFake.transfers.map((t) => t.amountCents)).toEqual([stored.payoutCents]);
		// The failed transfer and the retry used different keys (Stripe replays failures per key).
		const keys = transferPayout.mock.calls.map(([opts]) => opts.idempotencyKey);
		expect(new Set(keys).size).toBe(2);
		expect(await getDispute(disputeId)).toMatchObject({ status: 'resolved', executionError: null });
		expect((await getOrder(o.id)).status).toBe('completed');
	});

	it('finds a refund that reached Stripe but not our database', async () => {
		const { order: o, disputeId, admin } = await disputed();
		stripeFake.refunds.push({
			id: 're_lost',
			paymentIntentId: o.stripePaymentIntentId!,
			key: 'old',
			metadata: { dispute_id: disputeId }
		});
		await decideDispute(admin.id, disputeId, {
			decision: 'full_refund',
			refundCents: null,
			note: ''
		});
		expect(refundPayment).not.toHaveBeenCalled();
		expect((await getOrder(o.id)).stripeRefundId).toBe('re_lost');
	});

	it('lets only one run carry out a decision at a time, and takes over after the lease', async () => {
		const { disputeId, admin } = await disputed();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stripeFake.failNext.refund = true;
		await expect(
			decideDispute(admin.id, disputeId, { decision: 'full_refund', refundCents: null, note: '' })
		).rejects.toThrow();
		// A crashed run: started, never finished.
		const startedAt = new Date('2026-12-01T10:00:00Z');
		await db
			.update(dispute)
			.set({ executionStartedAt: startedAt })
			.where(eq(dispute.id, disputeId));
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(startedAt.getTime() + 2 * 60 * 1000 - 1000);
		await expect(executeDispute(disputeId)).rejects.toThrow('gerade ausgeführt');
		vi.setSystemTime(startedAt.getTime() + 2 * 60 * 1000 + 1000);
		await executeDispute(disputeId);
		expect((await getDispute(disputeId)).status).toBe('resolved');
		expect(stripeFake.refunds).toHaveLength(1);
	});

	it('holds the payout for a repairer without an active account until onboarding', async () => {
		const {
			order: o,
			disputeId,
			admin,
			repairer
		} = await disputed({
			repairerStripeStatus: 'pending'
		});
		await decideDispute(admin.id, disputeId, { decision: 'payout', refundCents: null, note: '' });
		expect(await getOrder(o.id)).toMatchObject({ status: 'completed', stripeTransferId: null });
		expect(stripeFake.transfers).toHaveLength(0);
		expect((await eventsOf(o.id)).at(-1)!.note).toContain('zur Auszahlung vorgemerkt');

		await db
			.update(repairerProfile)
			.set({ stripeStatus: 'active' })
			.where(eq(repairerProfile.userId, repairer.id));
		expect(await releasePayout(o.id)).toBe(true);
		expect(stripeFake.transfers[0].amountCents).toBe((await getDispute(disputeId)).payoutCents);
	});
});

describeDb('statements', () => {
	it('lets both parties and admins write, nobody else, and not after the decision', async () => {
		const { order: o, disputeId, admin, customer, repairer } = await disputed();
		await addStatement(disputeId, repairer, 'War beim Versand heil.');
		await addStatement(disputeId, customer, 'Foto anbei.');
		await addStatement(disputeId, { ...admin, isAdmin: true }, 'Bitte Foto der Verpackung.');
		const stranger = await createUser();
		await expect(addStatement(disputeId, stranger, 'Hallo')).rejects.toThrow('nicht gefunden');
		const view = await getDisputeForOrder(o.id);
		expect(view?.statements).toHaveLength(3);

		await decideDispute(admin.id, disputeId, { decision: 'payout', refundCents: null, note: '' });
		await expect(addStatement(disputeId, customer, 'Noch was')).rejects.toThrow(
			'schon entschieden'
		);
	});
});
