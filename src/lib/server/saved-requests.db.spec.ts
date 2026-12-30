// Swipe stack (#62) and Merkliste (#63): who sees what, saving / hiding, batch quotes.
import { beforeEach, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	hiddenRequest,
	notification,
	quote,
	repairRequest,
	savedRequest
} from '#lib/server/db/schema.ts';
import { listOpenRequests } from '#lib/server/requests.ts';
import {
	exportSavedAndHidden,
	hideRequest,
	listSavedRequests,
	merklisteNav,
	saveRequest,
	sendBatchQuotes,
	unhideRequest,
	unsaveRequest
} from '#lib/server/saved-requests.ts';
import { RateLimitError } from '#lib/server/rate-limit.ts';
import { anonymiseInTx } from '#lib/server/superadmin.ts';
import type { ParsedBatchItem } from '#lib/batch-quotes.ts';
import {
	createQuote,
	createRepairer,
	createRequest,
	createUser,
	daysFromNow,
	describeDb,
	resetDb
} from '../../test/db.ts';

beforeEach(resetDb);

const stack = async (repairerId: string) =>
	(await listOpenRequests({ forRepairerId: repairerId })).map((r) => r.id);

const values = {
	price: '49',
	estimatedDays: '3',
	handoverMode: 'shipping',
	includesReturnShipping: false,
	message: 'Ich tausche die Dichtung aus.',
	partsNote: ''
};
const ok = (requestId: string): ParsedBatchItem => ({
	requestId,
	values,
	ok: true,
	input: {
		price: 4900,
		estimatedDays: 3,
		handoverMode: 'shipping',
		includesReturnShipping: false,
		message: values.message,
		partsNote: ''
	}
});
const noLimit = async () => {};

describeDb('swipe stack', () => {
	it('shows public open requests of others only, never hidden, saved or quoted ones', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const other = await createRepairer();
		const visible = await createRequest(customer.id, { title: 'sichtbar' });
		const own = await createRequest(repairer.id, { title: 'eigene' });
		const hidden = await createRequest(customer.id);
		const saved = await createRequest(customer.id);
		const quoted = await createRequest(customer.id);
		const withdrawn = await createRequest(customer.id);
		const direct = await createRequest(customer.id, {
			visibility: 'direct',
			targetRepairerId: repairer.id
		});
		const reported = await createRequest(customer.id, { hiddenAt: new Date() });
		const closed = await createRequest(customer.id, { status: 'closed' });
		const expired = await createRequest(customer.id, { expiresAt: daysFromNow(-1) });

		await hideRequest(repairer.id, hidden.id);
		await saveRequest(repairer.id, saved.id);
		await createQuote(quoted.id, repairer.id);
		// A withdrawn quote allows a new one, so the request comes back.
		await createQuote(withdrawn.id, repairer.id, { status: 'withdrawn' });

		expect((await stack(repairer.id)).sort()).toEqual([visible.id, withdrawn.id].sort());
		// Another repairer still sees everything public and open (and the first one's own request).
		expect((await stack(other.id)).sort()).toEqual(
			[visible.id, own.id, hidden.id, saved.id, quoted.id, withdrawn.id].sort()
		);
		for (const id of [direct.id, reported.id, closed.id, expired.id]) {
			expect(await stack(other.id)).not.toContain(id);
		}
	});

	it('does not touch the normal list', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const r = await createRequest(customer.id);
		await hideRequest(repairer.id, r.id);
		expect((await listOpenRequests({})).map((x) => x.id)).toEqual([r.id]);
	});
});

describeDb('save and hide', () => {
	it('saving moves a hidden request onto the Merkliste and back, once per pair', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const r = await createRequest(customer.id);
		await hideRequest(repairer.id, r.id);
		await saveRequest(repairer.id, r.id);
		await saveRequest(repairer.id, r.id);
		expect(await db.select().from(savedRequest)).toHaveLength(1);
		expect(await db.select().from(hiddenRequest)).toHaveLength(0);

		await hideRequest(repairer.id, r.id);
		expect(await db.select().from(savedRequest)).toHaveLength(0);
		await unhideRequest(repairer.id, r.id);
		expect(await stack(repairer.id)).toEqual([r.id]);
	});

	it('refuses own, closed, someone else’s direct and reported requests', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const own = await createRequest(repairer.id);
		const closed = await createRequest(customer.id, { status: 'closed' });
		const direct = await createRequest(customer.id, {
			visibility: 'direct',
			targetRepairerId: (await createRepairer()).id
		});
		const reported = await createRequest(customer.id, { hiddenAt: new Date() });
		await expect(saveRequest(repairer.id, own.id)).rejects.toThrow('eigene Anfrage');
		await expect(saveRequest(repairer.id, closed.id)).rejects.toThrow('keine Angebote mehr');
		await expect(saveRequest(repairer.id, direct.id)).rejects.toThrow('nicht gefunden');
		await expect(saveRequest(repairer.id, reported.id)).rejects.toThrow('nicht gefunden');
		await expect(hideRequest(repairer.id, crypto.randomUUID())).rejects.toThrow('nicht gefunden');
		expect(await db.select().from(savedRequest)).toHaveLength(0);
	});

	it('the Merkliste keeps requests that closed, marked as not quotable', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const a = await createRequest(customer.id, { title: 'A' });
		const b = await createRequest(customer.id, { title: 'B' });
		await saveRequest(repairer.id, a.id);
		await saveRequest(repairer.id, b.id);
		await db
			.update(savedRequest)
			.set({ createdAt: daysFromNow(-1) })
			.where(eq(savedRequest.requestId, a.id));
		await createQuote(b.id, repairer.id);
		await db.update(repairRequest).set({ status: 'closed' }).where(eq(repairRequest.id, a.id));

		const list = await listSavedRequests(repairer.id);
		expect(list.map((s) => [s.title, s.quotable, s.hasOpenQuote])).toEqual([
			['B', true, true],
			['A', false, false]
		]);
		await unsaveRequest(repairer.id, a.id);
		expect(await listSavedRequests(repairer.id)).toHaveLength(1);
		// Nobody else sees it.
		expect(await listSavedRequests(customer.id)).toHaveLength(0);
	});

	it('does not count a quote that ran out as open', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const a = await createRequest(customer.id);
		await saveRequest(repairer.id, a.id);
		await createQuote(a.id, repairer.id, { validUntil: daysFromNow(-0.001) });
		expect((await listSavedRequests(repairer.id))[0].hasOpenQuote).toBe(false);
		expect((await merklisteNav(repairer.id)).count).toBe(1);
	});

	it('goes with the request, is in the export and goes with the account', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const a = await createRequest(customer.id, { title: 'Gemerkt' });
		const b = await createRequest(customer.id, { title: 'Weg' });
		await saveRequest(repairer.id, a.id);
		await hideRequest(repairer.id, b.id);
		const exported = await exportSavedAndHidden(repairer.id);
		expect(exported.merkliste.map((m) => m.anfrage)).toEqual(['Gemerkt']);
		expect(exported.ausgeblendet.map((m) => m.anfrage)).toEqual(['Weg']);

		await db.transaction((tx) => anonymiseInTx(tx, repairer.id));
		expect(await db.select().from(savedRequest)).toHaveLength(0);
		expect(await db.select().from(hiddenRequest)).toHaveLength(0);

		const other = await createRepairer();
		await saveRequest(other.id, a.id);
		await db.transaction((tx) => anonymiseInTx(tx, customer.id));
		// The customer's requests (without orders) are deleted: the saved row cascades.
		expect(await db.select().from(savedRequest)).toHaveLength(0);
	});
});

describeDb('merklisteNav (nav entry with count)', () => {
	it('counts saved requests still open to quote on, for this user only', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const [open1, open2, closed, expired, reported, quoted, othersOnly] = await Promise.all(
			['1', '2', '3', '4', '5', '6', '7'].map((t) => createRequest(customer.id, { title: t }))
		);
		for (const r of [open1, open2, closed, expired, reported, quoted]) {
			await saveRequest(repairer.id, r.id);
		}
		expect(await merklisteNav(repairer.id)).toEqual({ show: true, count: 6 });

		await db.update(repairRequest).set({ status: 'closed' }).where(eq(repairRequest.id, closed.id));
		await db
			.update(repairRequest)
			.set({ expiresAt: daysFromNow(-1) })
			.where(eq(repairRequest.id, expired.id));
		await db
			.update(repairRequest)
			.set({ hiddenAt: new Date() })
			.where(eq(repairRequest.id, reported.id));
		await createQuote(quoted.id, repairer.id);
		expect(await merklisteNav(repairer.id)).toEqual({ show: true, count: 2 });

		// Someone else's Merkliste doesn't count; a withdrawn quote makes it count again.
		const other = await createRepairer();
		await saveRequest(other.id, othersOnly.id);
		expect((await merklisteNav(repairer.id)).count).toBe(2);
		await db.update(quote).set({ status: 'withdrawn' }).where(eq(quote.requestId, quoted.id));
		expect((await merklisteNav(repairer.id)).count).toBe(3);

		// A banned customer's requests don't count.
		const bannedCustomer = await createUser({ bannedAt: new Date() });
		const fromBanned = await createRequest(bannedCustomer.id);
		await db.insert(savedRequest).values({ userId: repairer.id, requestId: fromBanned.id });
		expect((await merklisteNav(repairer.id)).count).toBe(3);
	});

	it('shows for repairers and for anyone with something saved, not for plain customers', async () => {
		const customer = await createUser();
		expect(await merklisteNav(customer.id)).toEqual({ show: false, count: 0 });
		expect(await merklisteNav((await createRepairer()).id)).toEqual({ show: true, count: 0 });

		const saver = await createUser();
		const r = await createRequest(customer.id);
		await saveRequest(saver.id, r.id);
		expect(await merklisteNav(saver.id)).toEqual({ show: true, count: 1 });
		// Still shown once nothing is left open on it, so the list stays reachable.
		await db.update(repairRequest).set({ status: 'closed' }).where(eq(repairRequest.id, r.id));
		expect(await merklisteNav(saver.id)).toEqual({ show: true, count: 0 });

		// Someone who quotes is a repairer too, even with nothing saved and no profile.
		const quoter = await createUser();
		await createQuote(r.id, quoter.id);
		expect(await merklisteNav(quoter.id)).toEqual({ show: true, count: 0 });
	});
});

describeDb('sendBatchQuotes', () => {
	it('sends valid quotes one by one, each with its own result', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const a = await createRequest(customer.id, { title: 'A' });
		const b = await createRequest(customer.id, { title: 'B' });
		const c = await createRequest(customer.id, { title: 'C', handoverModes: ['dropoff'] });
		const d = await createRequest(customer.id, { title: 'D' });
		for (const r of [a, b, c, d]) await saveRequest(repairer.id, r.id);

		const invalid: ParsedBatchItem = {
			requestId: d.id,
			values,
			ok: false,
			errors: { price: 'Bitte einen gültigen Preis angeben' }
		};
		const results = await sendBatchQuotes(
			repairer.id,
			[ok(a.id), ok(b.id), ok(c.id), invalid],
			noLimit
		);
		expect(results.map((r) => r.status)).toEqual(['sent', 'sent', 'error', 'invalid']);
		expect(results[2]).toMatchObject({ message: expect.stringContaining('Übergabeart') });

		// Both sent ones went through createQuote: quote, notification, off the Merkliste.
		const quotes = await db.select().from(quote).where(eq(quote.repairerId, repairer.id));
		expect(quotes.map((q) => q.requestId).sort()).toEqual([a.id, b.id].sort());
		const notes = await db.select().from(notification).where(eq(notification.userId, customer.id));
		expect(notes.filter((n) => n.type === 'new_quote')).toHaveLength(2);
		expect((await listSavedRequests(repairer.id)).map((s) => s.title).sort()).toEqual(['C', 'D']);

		// Sending again: the open quote is refused, like on the request page.
		await saveRequest(repairer.id, a.id);
		const again = await sendBatchQuotes(repairer.id, [ok(a.id)], noLimit);
		expect(again[0]).toMatchObject({
			status: 'error',
			message: expect.stringContaining('bereits')
		});
	});

	it('stops sending once the rate limit is used up, without losing the rest', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const a = await createRequest(customer.id);
		const b = await createRequest(customer.id);
		let left = 1;
		const limit = async () => {
			if (left-- <= 0) throw new RateLimitError(60);
		};
		const results = await sendBatchQuotes(repairer.id, [ok(a.id), ok(b.id)], limit);
		expect(results.map((r) => r.status)).toEqual(['sent', 'error']);
		expect(await db.select().from(quote)).toHaveLength(1);
	});
});
