// verifyNewPhotos against the real tables: one file may only belong to one request or listing
// photo, because removing the photo from one deletes the file. Storage itself is off in tests
// (no SUPABASE_URL), so a photo that passes the DB checks fails at the upload check instead.
import { beforeEach, expect, it } from 'vitest';
import { asc } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { category, listingImage, requestImage, serviceListing } from '#lib/server/db/schema.ts';
import { PHOTO_IN_USE, photosInUse, verifyNewPhotos } from '#lib/server/storage.ts';
import { createRepairer, createRequest, describeDb, resetDb } from '../../test/db.ts';

beforeEach(resetDb);

const photo = (userId: string) => `${userId}/${crypto.randomUUID()}.webp`;
const NO_STORAGE = 'nicht eingerichtet';

async function createListing(repairerId: string) {
	const [c] = await db.select().from(category).orderBy(asc(category.sortOrder)).limit(1);
	const [row] = await db
		.insert(serviceListing)
		.values({
			repairerId,
			categoryId: c.id,
			title: 'Kaffeemaschinen',
			description: 'Ich repariere Kaffeemaschinen.',
			handoverModes: ['dropoff']
		})
		.returning();
	return row;
}

describeDb('verifyNewPhotos (a file belongs to one photo row only)', () => {
	it('refuses a request photo for a listing and a listing photo for a request', async () => {
		// The user is customer and repairer at once: both photos are from their own folder.
		const me = await createRepairer();
		const request = await createRequest(me.id);
		const listing = await createListing(me.id);
		const onRequest = photo(me.id);
		const onListing = photo(me.id);
		await db.insert(requestImage).values({ requestId: request.id, storagePath: onRequest });
		await db.insert(listingImage).values({ listingId: listing.id, storagePath: onListing });

		expect(await photosInUse([onRequest, onListing, photo(me.id)])).toEqual(
			new Set([onRequest, onListing])
		);
		// Adding the request's photo to the listing (or the other way round) is refused...
		await expect(verifyNewPhotos(me.id, [onRequest])).rejects.toThrow(PHOTO_IN_USE);
		await expect(verifyNewPhotos(me.id, [photo(me.id), onListing])).rejects.toThrow(PHOTO_IN_USE);
		// ...also when the form keeps the item's own photos (`known`) and adds the other's.
		await expect(
			verifyNewPhotos(me.id, [onListing, onRequest], new Set([onListing]))
		).rejects.toThrow(PHOTO_IN_USE);
		// Its own known photo isn't "in use elsewhere", and a fresh path gets past the DB check
		// (to the upload check, which fails here because storage is off).
		expect(await verifyNewPhotos(me.id, [onListing], new Set([onListing]))).toEqual(new Set());
		await expect(verifyNewPhotos(me.id, [photo(me.id)])).rejects.toThrow(NO_STORAGE);
	});

	it('checks nothing for an empty list', async () => {
		expect(await photosInUse([])).toEqual(new Set());
	});
});
