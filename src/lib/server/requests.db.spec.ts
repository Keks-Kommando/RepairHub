// Characterisation tests for requests.ts (visibility and edit rules) as they are now. The
// direct-requests work changes this file; these pin the current behaviour, they don't define it.
import { beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { category, quote, repairRequest, requestImage, user } from '#lib/server/db/schema.ts';
import { pointOf } from '#lib/server/geo.ts';
import type { HandoverMode } from '#lib/handover.ts';
import { RENEW_WINDOW_DAYS } from '#lib/status.ts';
import { deletePhotos, verifyPhoto } from '#lib/server/storage.ts';
import {
	addToRequest,
	closeRequest,
	createRequest as createRequestFromForm,
	getRequest,
	getRequestForEdit,
	listOpenRequests,
	listOwnRequests,
	renewRequest,
	updateRequest
} from '#lib/server/requests.ts';
import {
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

// Photo uploads live in Supabase Storage; here every uploaded file is "there" unless a test says no.
// A thumbnail is only "there" for the photo paths a test puts into `thumbUploads`.
// verifyNewPhotos (shared with listings) calls verifyPhoto inside storage.ts, where a module mock
// can't reach it, so the mock rebuilds it on the mocked verifyPhoto: same rules, no Supabase.
const thumbUploads = vi.hoisted(() => new Set<string>());
vi.mock('#lib/server/storage.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/storage.ts')>();
	const { DomainError } = await import('#lib/server/errors.ts');
	const verifyPhoto = vi.fn<(path: string) => Promise<boolean>>(async () => true);
	return {
		...actual,
		verifyPhoto,
		deletePhotos: vi.fn(async () => {}),
		verifyNewPhotos: async (userId: string, paths: string[], known = new Set<string>()) => {
			const fresh = paths.filter((p) => !known.has(p));
			if (fresh.some((p) => !actual.isOwnPhotoPath(p, userId))) {
				throw new DomainError('Ungültiges Foto.');
			}
			if ((await actual.photosInUse(fresh)).size) {
				throw new DomainError(actual.PHOTO_IN_USE);
			}
			if ((await Promise.all(fresh.map((p) => verifyPhoto(p)))).includes(false)) {
				throw new DomainError(
					'Ein Foto ist nicht angekommen. Bitte entferne es und lade es neu hoch.'
				);
			}
			return new Set(fresh.filter((p) => thumbUploads.has(p)));
		}
	};
});

beforeEach(async () => {
	await resetDb();
	vi.mocked(verifyPhoto).mockClear();
	vi.mocked(deletePhotos).mockClear();
});

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describeDb('listOpenRequests (what repairers see)', () => {
	it('shows only open, unexpired requests of users who are not banned', async () => {
		const customer = await createUser();
		const banned = await createUser({ bannedAt: new Date() });
		const open = await createRequest(customer.id);
		await createRequest(customer.id, { expiresAt: daysFromNow(-0.01) });
		await createRequest(customer.id, { status: 'assigned' });
		await createRequest(customer.id, { status: 'closed' });
		await createRequest(customer.id, { status: 'expired' });
		await createRequest(banned.id);
		expect(ids(await listOpenRequests({}))).toEqual([open.id]);
	});

	it('leaves out requests an admin hid after a report, in browse, search and the map (#52)', async () => {
		const customer = await createUser();
		const berlin = { lat: 52.52, lng: 13.405 };
		const visible = await createRequest(customer.id, { title: 'Toaster sichtbar' });
		// Open on purpose: hiding closes a request too, but the list must not rely on that.
		await createRequest(customer.id, { title: 'Toaster gemeldet', hiddenAt: new Date() });
		await db.update(repairRequest).set({ location: pointOf(berlin) });
		expect(ids(await listOpenRequests({}))).toEqual([visible.id]);
		expect(ids(await listOpenRequests({ q: 'Toaster' }))).toEqual([visible.id]);
		expect(ids(await listOpenRequests({ customerId: customer.id }))).toEqual([visible.id]);
		expect(
			ids(
				await listOpenRequests({
					withCover: false,
					sort: 'naechste',
					distance: { origin: berlin, radiusKm: 10, includeShipping: false }
				})
			)
		).toEqual([visible.id]);
	});

	it('hides a request the moment it expires, even before the cron run', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id, { expiresAt: daysFromNow(1) });
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(r.expiresAt.getTime() - 1);
		expect(ids(await listOpenRequests({}))).toEqual([r.id]);
		vi.setSystemTime(r.expiresAt);
		expect(await listOpenRequests({})).toEqual([]);
	});

	it('brings requests of an unbanned user back', async () => {
		const customer = await createUser({ bannedAt: new Date() });
		const r = await createRequest(customer.id);
		expect(await listOpenRequests({})).toEqual([]);
		await db.update(user).set({ bannedAt: null }).where(eq(user.id, customer.id));
		expect(ids(await listOpenRequests({}))).toEqual([r.id]);
	});

	it('filters by owner, handover mode and budget (a budget range hides requests without one)', async () => {
		const a = await createUser();
		const b = await createUser();
		const shipOnly = await createRequest(a.id, { handoverModes: ['shipping'], budgetCents: 3000 });
		const dropoff = await createRequest(b.id, { handoverModes: ['dropoff'], budgetCents: null });
		expect(ids(await listOpenRequests({ customerId: a.id }))).toEqual([shipOnly.id]);
		expect(ids(await listOpenRequests({ handoverModes: ['dropoff'] }))).toEqual([dropoff.id]);
		expect(ids(await listOpenRequests({ budgetMinCents: 1 }))).toEqual([shipOnly.id]);
		expect(await listOpenRequests({ budgetMaxCents: 2999 })).toEqual([]);
		expect(ids(await listOpenRequests({ budgetMaxCents: 3000 }))).toEqual([shipOnly.id]);
	});

	it('nearest first: only the nearest make the page, in the same order as without a limit', async () => {
		const customer = await createUser();
		const origin = { lat: 48.1, lng: 11.6 };
		// Two pairs share a position (one PLZ): those tie on distance and go newest first.
		const make = async (
			lat: number,
			lng: number,
			handoverModes: HandoverMode[],
			hoursAgo: number
		) => {
			const r = await createRequest(customer.id, {
				handoverModes,
				createdAt: new Date(Date.now() - hoursAgo * 3_600_000)
			});
			await db
				.update(repairRequest)
				.set({ location: pointOf({ lat, lng }) })
				.where(eq(repairRequest.id, r.id));
			return r;
		};
		const near = await make(48.11, 11.6, ['dropoff'], 5);
		const nearTwin = await make(48.11, 11.6, ['dropoff'], 1);
		const shipping = [
			await make(48.4, 11.6, ['shipping'], 3),
			await make(48.4, 11.6, ['shipping'], 2),
			await make(49.5, 11.0, ['shipping'], 4),
			await make(52.5, 13.4, ['shipping'], 6)
		];
		await make(48.6, 11.6, ['dropoff'], 1); // 55 km, no shipping: outside 25 km
		const list = async (limit: number, radiusKm: number | null) =>
			(
				await listOpenRequests({
					distance: { origin, radiusKm, includeShipping: true },
					sort: 'naechste',
					limit
				})
			).map((r) => r.id);

		const all = await list(50, 25);
		expect(all).toEqual([
			nearTwin.id,
			near.id,
			shipping[1].id,
			shipping[0].id,
			...shipping.slice(2).map((r) => r.id)
		]);
		for (const limit of [1, 2, 3, 4, 5]) expect(await list(limit, 25)).toEqual(all.slice(0, limit));
		const everywhere = await list(50, null);
		expect(everywhere).toHaveLength(7);
		for (const limit of [1, 3, 5, 6]) {
			expect(await list(limit, null)).toEqual(everywhere.slice(0, limit));
		}
	});

	it('leaves out the cover photo for the map', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id);
		await db.insert(requestImage).values({ requestId: r.id, storagePath: `${customer.id}/a.webp` });
		const [card] = await listOpenRequests({});
		expect(card.coverUrl).toMatch(/a\.webp$/);
		const [pin] = await listOpenRequests({ withCover: false });
		expect(pin).toMatchObject({ id: r.id, coverUrl: null });
	});
});

describeDb('getRequestForEdit (Technical.md 3.3)', () => {
	it('is full until the first quote, add-only after it, locked once not open', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id);
		expect((await getRequestForEdit(r.id, customer.id))?.mode).toBe('full');

		const q = await createQuote(r.id, (await createRepairer()).id);
		expect((await getRequestForEdit(r.id, customer.id))?.mode).toBe('addOnly');

		// A withdrawn quote doesn't count, so the request is fully editable again.
		await db.update(quote).set({ status: 'withdrawn' }).where(eq(quote.id, q.id));
		expect((await getRequestForEdit(r.id, customer.id))?.mode).toBe('full');

		await closeRequest(r.id, customer.id);
		expect((await getRequestForEdit(r.id, customer.id))?.mode).toBe('locked');
	});

	it('is nothing for anyone but the owner', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id);
		expect(await getRequestForEdit(r.id, (await createUser()).id)).toBeNull();
	});
});

describeDb('closeRequest', () => {
	it('rejects open quotes and leaves other quotes alone', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id);
		const pending = await createQuote(r.id, (await createRepairer()).id);
		const withdrawn = await createQuote(r.id, (await createRepairer()).id, { status: 'withdrawn' });
		await closeRequest(r.id, customer.id);
		expect((await getRequestRow(r.id)).status).toBe('closed');
		expect((await getQuoteRow(pending.id)).status).toBe('rejected');
		expect((await getQuoteRow(withdrawn.id)).status).toBe('withdrawn');
	});

	it('can close an expired request, but not one with an order or someone else’s', async () => {
		const customer = await createUser();
		const expired = await createRequest(customer.id, { status: 'expired' });
		await closeRequest(expired.id, customer.id);
		const assigned = await createRequest(customer.id, { status: 'assigned' });
		await expect(closeRequest(assigned.id, customer.id)).rejects.toThrow('nicht zurückgezogen');
		const other = await createRequest(customer.id);
		await expect(closeRequest(other.id, (await createUser()).id)).rejects.toThrow(
			'nicht zurückgezogen'
		);
		await expect(closeRequest(expired.id, customer.id)).rejects.toThrow('nicht zurückgezogen');
	});
});

describeDb('renewRequest', () => {
	it(`renews an expired request, or an open one within ${RENEW_WINDOW_DAYS} days of expiry`, async () => {
		const customer = await createUser();
		const expired = await createRequest(customer.id, {
			status: 'expired',
			expiresAt: daysFromNow(-5)
		});
		await renewRequest(expired.id, customer.id);
		const renewed = await getRequestRow(expired.id);
		expect(renewed.status).toBe('open');
		expect(renewed.expiresAt.getTime()).toBeGreaterThan(daysFromNow(29).getTime());

		const early = await createRequest(customer.id, {
			expiresAt: daysFromNow(RENEW_WINDOW_DAYS + 1)
		});
		await expect(renewRequest(early.id, customer.id)).rejects.toThrow('nicht verlängert');
		const due = await createRequest(customer.id, {
			expiresAt: daysFromNow(RENEW_WINDOW_DAYS - 0.1)
		});
		await expect(renewRequest(due.id, customer.id)).resolves.toBeUndefined();
	});

	it('never renews a closed or assigned request, or someone else’s', async () => {
		const customer = await createUser();
		for (const status of ['closed', 'assigned'] as const) {
			const r = await createRequest(customer.id, { status, expiresAt: daysFromNow(-1) });
			await expect(renewRequest(r.id, customer.id)).rejects.toThrow('nicht verlängert');
		}
		const r = await createRequest(customer.id, { status: 'expired' });
		await expect(renewRequest(r.id, (await createUser()).id)).rejects.toThrow('nicht gefunden');
	});
});

describeDb('listOwnRequests', () => {
	it('counts only pending quotes', async () => {
		const customer = await createUser();
		const r = await createRequest(customer.id);
		await createQuote(r.id, (await createRepairer()).id);
		await createQuote(r.id, (await createRepairer()).id);
		await createQuote(r.id, (await createRepairer()).id, { status: 'withdrawn' });
		const empty = await createRequest(customer.id);
		const rows = await listOwnRequests(customer.id);
		expect(Object.fromEntries(rows.map((row) => [row.id, row.pendingQuotes]))).toEqual({
			[r.id]: 2,
			[empty.id]: 0
		});
	});
});

describeDb('creating and editing a request', () => {
	const photo = (userId: string) => `${userId}/${crypto.randomUUID()}.webp`;

	async function formInput(userId: string, photos = [photo(userId)]) {
		const [c] = await db.select().from(category).limit(1);
		return {
			categoryId: c.id,
			title: 'Toaster bleibt kalt',
			description: 'Er wird nicht mehr warm, Kontrolllampe geht an.',
			brand: '',
			model: '',
			budget: null,
			timeframe: null,
			handoverModes: ['shipping' as const],
			plz: '10115',
			city: 'Berlin',
			photos
		};
	}

	it('creates an open request with its photos in order, for 30 days', async () => {
		const customer = await createUser();
		const photos = [photo(customer.id), photo(customer.id)];
		const created = await createRequestFromForm(customer.id, await formInput(customer.id, photos));
		const row = await getRequestRow(created!.id);
		expect(row).toMatchObject({ status: 'open', brand: null, customerId: customer.id });
		expect(row.expiresAt.getTime()).toBeGreaterThan(daysFromNow(29.9).getTime());
		const edit = await getRequestForEdit(created!.id, customer.id);
		expect(edit?.request.photos.map((p) => p.path)).toEqual(photos);
	});

	it('remembers which photos have a thumbnail, also across an edit, and cards use it', async () => {
		const customer = await createUser();
		const [withThumb, without, added] = [
			photo(customer.id),
			photo(customer.id),
			photo(customer.id)
		];
		thumbUploads.add(withThumb).add(added);
		const { id } = (await createRequestFromForm(
			customer.id,
			await formInput(customer.id, [withThumb, without])
		))!;
		const hasThumb = async () =>
			(await getRequestForEdit(id, customer.id))?.request.photos.map((p) => p.hasThumb);
		expect(await hasThumb()).toEqual([true, false]);

		await updateRequest(id, customer.id, await formInput(customer.id, [without, added, withThumb]));
		expect(await hasThumb()).toEqual([false, true, true]);
		// The cover is the photo without a thumbnail now: the card falls back to the original.
		const [card] = await listOpenRequests({ customerId: customer.id });
		expect(card.coverUrl).toMatch(new RegExp(`${without.split('/')[1]}$`));

		await updateRequest(id, customer.id, await formInput(customer.id, [added]));
		const [thumbCard] = await listOpenRequests({ customerId: customer.id });
		expect(thumbCard.coverUrl).toMatch(/_thumb\.webp$/);
	});

	it('stores the size the browser sent for new photos; photos already attached keep theirs', async () => {
		const customer = await createUser();
		const [sized, unsized, added, later] = Array.from({ length: 4 }, () => photo(customer.id));
		const { id } = (await createRequestFromForm(customer.id, {
			...(await formInput(customer.id, [sized, unsized])),
			photoSizes: [`${sized}=1600x1200`, `${unsized}=garbage`, `${added}=10x10`]
		}))!;
		const sizes = async () =>
			(await getRequest(id))?.photos.map(({ width, height }) => [width, height]);
		expect(await sizes()).toEqual([
			[1600, 1200],
			[null, null]
		]);

		// A new size for a known photo is ignored; the new photo gets its own.
		await updateRequest(id, customer.id, {
			...(await formInput(customer.id, [unsized, added, sized])),
			photoSizes: [`${sized}=1x1`, `${unsized}=5x5`, `${added}=900x1600`]
		});
		expect(await sizes()).toEqual([
			[null, null],
			[900, 1600],
			[1600, 1200]
		]);

		await createQuote(id, (await createRepairer()).id);
		await addToRequest(id, customer.id, {
			addendum: '',
			photos: [later],
			photoSizes: [`${later}=1200x1600`, `${sized}=2x2`]
		});
		expect(await sizes()).toEqual([
			[null, null],
			[900, 1600],
			[1600, 1200],
			[1200, 1600]
		]);
	});

	it('refuses photos from another user’s folder, missing uploads and unknown PLZ', async () => {
		const customer = await createUser();
		const other = await createUser();
		await expect(
			createRequestFromForm(customer.id, await formInput(customer.id, [photo(other.id)]))
		).rejects.toThrow('Ungültiges Foto.');
		vi.mocked(verifyPhoto).mockResolvedValueOnce(false);
		await expect(createRequestFromForm(customer.id, await formInput(customer.id))).rejects.toThrow(
			'nicht angekommen'
		);
		await expect(
			createRequestFromForm(customer.id, { ...(await formInput(customer.id)), plz: '00000' })
		).rejects.toThrow();
		expect(await listOwnRequests(customer.id)).toEqual([]);
	});

	it('refuses a photo that already belongs to another request', async () => {
		const customer = await createUser();
		const input = await formInput(customer.id);
		await createRequestFromForm(customer.id, input);
		await expect(createRequestFromForm(customer.id, input)).rejects.toThrow(
			'gehört schon zu einer anderen Anfrage'
		);
	});

	it('edits fully before the first quote and deletes removed photos', async () => {
		const customer = await createUser();
		const [keep, drop] = [photo(customer.id), photo(customer.id)];
		const { id } = (await createRequestFromForm(
			customer.id,
			await formInput(customer.id, [keep, drop])
		))!;
		vi.mocked(verifyPhoto).mockClear();
		const added = photo(customer.id);
		await updateRequest(id, customer.id, {
			...(await formInput(customer.id, [added, keep])),
			title: 'Toaster neu beschrieben'
		});
		expect((await getRequestRow(id)).title).toBe('Toaster neu beschrieben');
		// Only the new photo is checked again.
		expect(vi.mocked(verifyPhoto).mock.calls.map(([path]) => path)).toEqual([added]);
		expect(vi.mocked(deletePhotos)).toHaveBeenCalledWith([drop]);
		const edit = await getRequestForEdit(id, customer.id);
		expect(edit?.request.photos.map((p) => p.path)).toEqual([added, keep]);
	});

	it('after the first quote only allows a dated addendum and more photos, up to the limit', async () => {
		const customer = await createUser();
		const first = photo(customer.id);
		const { id } = (await createRequestFromForm(
			customer.id,
			await formInput(customer.id, [first])
		))!;
		await createQuote(id, (await createRepairer()).id);
		await expect(updateRequest(id, customer.id, await formInput(customer.id))).rejects.toThrow(
			'Es gibt schon Angebote'
		);

		vi.useFakeTimers({ toFake: ['Date'] });
		// 23:30 UTC is already the next day in Berlin.
		vi.setSystemTime(new Date('2026-12-01T23:30:00Z'));
		const more = photo(customer.id);
		await addToRequest(id, customer.id, { addendum: 'Riecht verbrannt.', photos: [first, more] });
		vi.useRealTimers();
		const row = await getRequestRow(id);
		expect(row.description).toBe(
			'Er wird nicht mehr warm, Kontrolllampe geht an.\n\nNachtrag vom 2.12.2026:\nRiecht verbrannt.'
		);
		const edit = await getRequestForEdit(id, customer.id);
		expect(edit?.request.photos.map((p) => p.path)).toEqual([first, more]);

		const tooMany = Array.from({ length: 7 }, () => photo(customer.id));
		await expect(addToRequest(id, customer.id, { addendum: '', photos: tooMany })).rejects.toThrow(
			'Höchstens 8 Fotos'
		);
	});

	it('cannot edit or add to someone else’s or a closed request', async () => {
		const customer = await createUser();
		const { id } = (await createRequestFromForm(customer.id, await formInput(customer.id)))!;
		const stranger = await createUser();
		await expect(addToRequest(id, stranger.id, { addendum: 'Hallo', photos: [] })).rejects.toThrow(
			'Anfrage nicht gefunden.'
		);
		await closeRequest(id, customer.id);
		await expect(
			addToRequest(id, customer.id, { addendum: 'Noch was', photos: [] })
		).rejects.toThrow('nicht mehr bearbeitet');
	});
});
