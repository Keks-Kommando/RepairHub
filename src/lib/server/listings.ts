// Service listings (#33, Technical.md 3.4) and the customer-side repairer search (#34, 3.11).
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	category,
	listingImage,
	plz as plzTable,
	repairerProfile,
	serviceListing,
	user
} from '#lib/server/db/schema.ts';
import { DomainError, isUniqueViolation } from '#lib/server/errors.ts';
import { latOf, lngOf, pointOf } from '#lib/server/geo.ts';
import { repairerRatingColumns } from '#lib/server/reviews.ts';
import { deletePhotos, photoUrl, thumbUrl, verifyNewPhotos } from '#lib/server/storage.ts';
import type { HandoverMode } from '#lib/handover.ts';
import { sizesOf, type PhotoSize } from '#lib/photo-sizes.ts';
import type { ListingInput } from '#lib/schemas/listing.ts';
import type { RepairerSort } from '#lib/repairer-filters.ts';
import { splitSearchQuery } from '#lib/search.ts';

/** Most listings one repairer can have; plenty for real use, a cap against spam. */
export const MAX_LISTINGS_PER_REPAIRER = 30;

/**
 * A listing is public when it is switched on, not hidden by an admin, and its repairer has the
 * repairer profile switched on and is neither banned nor deleted. Needs `user` and
 * `repairerProfile` joined.
 */
const isPublicListing = and(
	eq(serviceListing.isActive, true),
	isNull(serviceListing.hiddenAt),
	eq(repairerProfile.enabled, true),
	isNull(user.bannedAt),
	isNull(user.deletedAt)
)!;

/** The centre of the repairer's profile PLZ (listings have no location of their own). */
const repairerLocation = sql`(select ${plzTable.location} from ${plzTable} where ${plzTable.plz} = ${user.plz})`;

const coverPath = sql<string | null>`(
	select ${listingImage.storagePath} from ${listingImage}
	where ${listingImage.listingId} = ${serviceListing.id}
	order by ${listingImage.sortOrder} limit 1
)`;
const coverHasThumb = sql<boolean>`coalesce((
	select ${listingImage.hasThumb} from ${listingImage}
	where ${listingImage.listingId} = ${serviceListing.id}
	order by ${listingImage.sortOrder} limit 1
), false)`;

/** The cover photo's URLs: the original, and its thumbnail if it has one (else null). */
function coverUrls({
	coverPath,
	coverHasThumb
}: {
	coverPath: string | null;
	coverHasThumb: boolean;
}) {
	return {
		coverUrl: coverPath ? photoUrl(coverPath) : null,
		coverThumbUrl: coverPath && coverHasThumb ? thumbUrl(coverPath, true) : null
	};
}

async function listPhotos(listingId: string) {
	const rows = await db
		.select({
			path: listingImage.storagePath,
			hasThumb: listingImage.hasThumb,
			width: listingImage.width,
			height: listingImage.height
		})
		.from(listingImage)
		.where(eq(listingImage.listingId, listingId))
		.orderBy(asc(listingImage.sortOrder));
	return rows.map(({ path, hasThumb, width, height }) => ({
		path,
		hasThumb,
		width,
		height,
		url: photoUrl(path),
		thumbUrl: thumbUrl(path, hasThumb)
	}));
}

// ---------------------------------------------------------------------------
// The repairer's own listings

/**
 * What a repairer needs before they can offer listings: the repairer profile switched on, and
 * the handover modes a listing may choose from.
 */
export async function getListingPrerequisites(userId: string) {
	const profile = await db.query.repairerProfile.findFirst({
		where: eq(repairerProfile.userId, userId),
		columns: { enabled: true, handoverModes: true }
	});
	return {
		enabled: Boolean(profile?.enabled),
		handoverModes: (profile?.handoverModes ?? []) as HandoverMode[]
	};
}

export async function listOwnListings(repairerId: string) {
	const rows = await db
		.select({
			id: serviceListing.id,
			title: serviceListing.title,
			priceFromCents: serviceListing.priceFromCents,
			handoverModes: serviceListing.handoverModes,
			isActive: serviceListing.isActive,
			hiddenAt: serviceListing.hiddenAt,
			updatedAt: serviceListing.updatedAt,
			categoryName: category.name,
			coverPath,
			coverHasThumb
		})
		.from(serviceListing)
		.innerJoin(category, eq(serviceListing.categoryId, category.id))
		.where(eq(serviceListing.repairerId, repairerId))
		.orderBy(desc(serviceListing.createdAt));
	return rows.map(({ coverPath, coverHasThumb, ...row }) => ({
		...row,
		...coverUrls({ coverPath, coverHasThumb })
	}));
}

/** The owner's listing for the edit form; null if it isn't theirs. */
export async function getOwnListing(listingId: string, repairerId: string) {
	const row = await db.query.serviceListing.findFirst({
		where: and(eq(serviceListing.id, listingId), eq(serviceListing.repairerId, repairerId))
	});
	if (!row) return null;
	return { ...row, photos: await listPhotos(listingId) };
}

/** Checks a listing against the repairer's profile: switched on, and modes they offer. */
async function checkAgainstProfile(repairerId: string, input: ListingInput) {
	const profile = await getListingPrerequisites(repairerId);
	if (!profile.enabled) {
		throw new DomainError('Schalte zuerst dein Reparateur-Profil ein, um Leistungen anzubieten.');
	}
	const offered = new Set(profile.handoverModes);
	if (input.handoverModes.some((m) => !offered.has(m))) {
		throw new DomainError('Wähle nur Übergabearten, die du in deinem Reparateur-Profil anbietest.');
	}
	const [cat] = await db
		.select({ id: category.id })
		.from(category)
		.where(eq(category.id, input.categoryId));
	if (!cat) throw new DomainError('Diese Kategorie gibt es nicht mehr.');
}

const listingFields = (input: ListingInput) => ({
	categoryId: input.categoryId,
	title: input.title,
	description: input.description,
	priceFromCents: input.priceFrom,
	handoverModes: input.handoverModes,
	isActive: input.isActive
});

/** `thumbs`: the photos whose thumbnail is in storage; `sizes`: their pixel size, where known. */
const photoRows = (
	listingId: string,
	paths: string[],
	thumbs: Set<string>,
	sizes: Map<string, PhotoSize>
) =>
	paths.map((storagePath, sortOrder) => ({
		listingId,
		storagePath,
		hasThumb: thumbs.has(storagePath),
		width: sizes.get(storagePath)?.width ?? null,
		height: sizes.get(storagePath)?.height ?? null,
		sortOrder
	}));

function rethrowPhotoReuse(error: unknown): never {
	if (isUniqueViolation(error)) throw new DomainError('Ein Foto gehört schon woandershin.');
	throw error;
}

export async function createListing(repairerId: string, input: ListingInput) {
	await checkAgainstProfile(repairerId, input);
	const [{ n }] = await db
		.select({ n: sql<number>`count(*)::int` })
		.from(serviceListing)
		.where(eq(serviceListing.repairerId, repairerId));
	if (n >= MAX_LISTINGS_PER_REPAIRER) {
		throw new DomainError(`Höchstens ${MAX_LISTINGS_PER_REPAIRER} Leistungen pro Reparateur.`);
	}
	const thumbs = await verifyNewPhotos(repairerId, input.photos);
	try {
		return await db.transaction(async (tx) => {
			const [created] = await tx
				.insert(serviceListing)
				.values({ repairerId, ...listingFields(input) })
				.returning({ id: serviceListing.id });
			if (input.photos.length) {
				await tx
					.insert(listingImage)
					.values(photoRows(created.id, input.photos, thumbs, sizesOf([], input.photoSizes)));
			}
			return created;
		});
	} catch (e) {
		rethrowPhotoReuse(e);
	}
}

export async function updateListing(listingId: string, repairerId: string, input: ListingInput) {
	const existing = await getOwnListing(listingId, repairerId);
	if (!existing) throw new DomainError('Leistung nicht gefunden.');
	await checkAgainstProfile(repairerId, input);
	const known = new Set(existing.photos.map((p) => p.path));
	const fresh = await verifyNewPhotos(repairerId, input.photos, known);
	const thumbs = new Set([
		...fresh,
		...existing.photos.filter((p) => p.hasThumb).map((p) => p.path)
	]);
	const sizes = sizesOf(existing.photos, input.photoSizes);
	try {
		await db.transaction(async (tx) => {
			await tx
				.update(serviceListing)
				.set(listingFields(input))
				.where(and(eq(serviceListing.id, listingId), eq(serviceListing.repairerId, repairerId)));
			// Simplest way to apply removals and the new order: replace all rows.
			await tx.delete(listingImage).where(eq(listingImage.listingId, listingId));
			if (input.photos.length) {
				await tx.insert(listingImage).values(photoRows(listingId, input.photos, thumbs, sizes));
			}
		});
	} catch (e) {
		rethrowPhotoReuse(e);
	}
	const kept = new Set(input.photos);
	await deletePhotos([...known].filter((p) => !kept.has(p)));
}

/** The on/off toggle in "Meine Leistungen". */
export async function setListingActive(listingId: string, repairerId: string, active: boolean) {
	if (active) {
		const profile = await getListingPrerequisites(repairerId);
		if (!profile.enabled) {
			throw new DomainError('Schalte zuerst dein Reparateur-Profil ein.');
		}
	}
	const updated = await db
		.update(serviceListing)
		.set({ isActive: active })
		.where(and(eq(serviceListing.id, listingId), eq(serviceListing.repairerId, repairerId)))
		.returning({ id: serviceListing.id });
	if (!updated.length) throw new DomainError('Leistung nicht gefunden.');
}

/**
 * Deletes a listing and its photos. Direct requests sent from it stay; they only lose the link
 * (`service_listing_id` is set null).
 */
export async function deleteListing(listingId: string, repairerId: string) {
	const photos = await listPhotos(listingId);
	const deleted = await db
		.delete(serviceListing)
		.where(and(eq(serviceListing.id, listingId), eq(serviceListing.repairerId, repairerId)))
		.returning({ id: serviceListing.id });
	if (!deleted.length) throw new DomainError('Leistung nicht gefunden.');
	await deletePhotos(photos.map((p) => p.path));
}

// ---------------------------------------------------------------------------
// Public side

/**
 * A listing for its detail page. Not public ones (switched off, hidden, banned repairer) are only
 * returned to the owner and admins, flagged with `isPublic: false`.
 */
export async function getListing(listingId: string, viewer?: { id: string; isAdmin?: boolean }) {
	const [row] = await db
		.select({
			id: serviceListing.id,
			title: serviceListing.title,
			description: serviceListing.description,
			priceFromCents: serviceListing.priceFromCents,
			handoverModes: serviceListing.handoverModes,
			isActive: serviceListing.isActive,
			hiddenAt: serviceListing.hiddenAt,
			categoryId: serviceListing.categoryId,
			categoryName: category.name,
			categorySlug: category.slug,
			repairerId: serviceListing.repairerId,
			repairerName: user.name,
			repairerImage: user.image,
			repairerCity: user.city,
			repairerBannedAt: user.bannedAt,
			kind: repairerProfile.kind,
			companyName: repairerProfile.companyName,
			serviceRadiusKm: repairerProfile.serviceRadiusKm,
			isPublic: sql<boolean>`${isPublicListing}`,
			...repairerRatingColumns(serviceListing.repairerId)
		})
		.from(serviceListing)
		.innerJoin(category, eq(serviceListing.categoryId, category.id))
		.innerJoin(user, eq(serviceListing.repairerId, user.id))
		.innerJoin(repairerProfile, eq(repairerProfile.userId, user.id))
		.where(and(eq(serviceListing.id, listingId), isNull(user.deletedAt)));
	if (!row) return null;
	const privileged = viewer && (viewer.id === row.repairerId || viewer.isAdmin);
	if (!row.isPublic && !privileged) return null;
	return { ...row, photos: await listPhotos(listingId) };
}

/** The public listings of one repairer, for /reparateure/[id]. */
export async function listPublicListingsOf(repairerId: string) {
	const rows = await db
		.select({
			id: serviceListing.id,
			title: serviceListing.title,
			priceFromCents: serviceListing.priceFromCents,
			handoverModes: serviceListing.handoverModes,
			categoryName: category.name,
			coverPath,
			coverHasThumb
		})
		.from(serviceListing)
		.innerJoin(category, eq(serviceListing.categoryId, category.id))
		.innerJoin(user, eq(serviceListing.repairerId, user.id))
		.innerJoin(repairerProfile, eq(repairerProfile.userId, user.id))
		.where(and(eq(serviceListing.repairerId, repairerId), isPublicListing))
		.orderBy(asc(serviceListing.title));
	return rows.map(({ coverPath, coverHasThumb, ...row }) => ({
		...row,
		...coverUrls({ coverPath, coverHasThumb })
	}));
}

/**
 * Pre-fill for a direct request (#35): the listing must be public and not the customer's own.
 * Null if it can't be used.
 */
export async function getListingForDirectRequest(listingId: string, customerId: string) {
	const listing = await getListing(listingId);
	if (!listing || listing.repairerId === customerId) return null;
	return listing;
}

// ---------------------------------------------------------------------------
// Search (#34): "Reparateur finden"

export type RepairerSearch = {
	categorySlug?: string;
	q?: string;
	handoverModes?: HandoverMode[];
	origin?: { lat: number; lng: number } | null;
	/** Only within this many km of `origin`; shipping offers are shown regardless if allowed. */
	radiusKm?: number | null;
	includeShipping?: boolean;
	minRating?: number | null;
	kind?: 'private' | 'business' | null;
	sort?: RepairerSort;
	limit?: number;
};

async function categoryIdsFor(slug: string | undefined) {
	if (!slug) return null;
	const selected = await db.query.category.findFirst({
		where: eq(category.slug, slug),
		with: { children: true }
	});
	return selected ? [selected.id, ...selected.children.map((c) => c.id)] : null;
}

/** German full-text search like the request search (#27), with a substring fallback. */
function textCondition(q: string, vector: SQL | typeof serviceListing.searchVector, fallback: SQL) {
	const { words, prefix } = splitSearchQuery(q);
	const full = sql`websearch_to_tsquery('german'::regconfig, ${words})`;
	const startsWith = sql`to_tsquery('german'::regconfig, ${prefix + ':*'})`;
	const tsQuery = !prefix ? full : words ? sql`(${full} && ${startsWith})` : startsWith;
	return {
		tsQuery,
		condition: sql`(case when numnode(${tsQuery}) = 0 then ${fallback} else ${vector} @@ ${tsQuery} end)`
	};
}

const likePattern = (q: string) => `%${q.replace(/[%_\\]/g, '\\$&')}%`;

const modesArray = (modes: HandoverMode[]) =>
	sql`array[${sql.join(
		modes.map((m) => sql`${m}`),
		sql`, `
	)}]::handover_mode[]`;

/** Listings matching the customer's search, one card each. */
export async function searchListings(filters: RepairerSearch) {
	const rating = repairerRatingColumns(serviceListing.repairerId);
	const conditions: SQL[] = [isPublicListing];

	const categoryIds = await categoryIdsFor(filters.categorySlug);
	if (categoryIds) conditions.push(inArray(serviceListing.categoryId, categoryIds));

	let tsQuery: SQL | null = null;
	if (filters.q) {
		const pattern = likePattern(filters.q);
		const text = textCondition(
			filters.q,
			serviceListing.searchVector,
			or(ilike(serviceListing.title, pattern), ilike(serviceListing.description, pattern))!
		);
		tsQuery = text.tsQuery;
		// The repairer's or company name finds their listings too.
		conditions.push(
			or(
				text.condition,
				ilike(user.name, pattern),
				ilike(sql`coalesce(${repairerProfile.companyName}, '')`, pattern)
			)!
		);
	}
	if (filters.handoverModes?.length) {
		conditions.push(sql`${serviceListing.handoverModes} && ${modesArray(filters.handoverModes)}`);
	}
	if (filters.kind) conditions.push(eq(repairerProfile.kind, filters.kind));
	if (filters.minRating) {
		conditions.push(sql`coalesce(${rating.ratingAverage}, 0) >= ${filters.minRating}`);
	}

	const origin = filters.origin ? pointOf(filters.origin) : null;
	if (origin && filters.radiusKm) {
		const within = sql`ST_DWithin(${repairerLocation}, ${origin}, ${filters.radiusKm * 1000})`;
		conditions.push(
			filters.includeShipping !== false
				? or(within, sql`'shipping' = any(${serviceListing.handoverModes})`)!
				: within
		);
	}
	const distanceKm = origin
		? sql<number | null>`ST_Distance(${repairerLocation}, ${origin}) / 1000`.mapWith(Number)
		: null;

	const newest = desc(serviceListing.createdAt);
	const sort = filters.sort ?? 'bewertung';
	const orderBy =
		sort === 'relevanz' && tsQuery
			? [sql`ts_rank(${serviceListing.searchVector}, ${tsQuery}) desc`, newest]
			: sort === 'naechste' && distanceKm
				? [sql`${distanceKm} asc nulls last`, newest]
				: sort === 'preis'
					? [sql`${serviceListing.priceFromCents} asc nulls last`, newest]
					: [sql`${rating.ratingAverage} desc nulls last`, sql`${rating.ratingCount} desc`, newest];

	const rows = await db
		.select({
			id: serviceListing.id,
			title: serviceListing.title,
			priceFromCents: serviceListing.priceFromCents,
			handoverModes: serviceListing.handoverModes,
			categoryName: category.name,
			repairerId: user.id,
			repairerName: user.name,
			repairerImage: user.image,
			repairerCity: user.city,
			kind: repairerProfile.kind,
			companyName: repairerProfile.companyName,
			coverPath,
			coverHasThumb,
			lat: latOf(repairerLocation),
			lng: lngOf(repairerLocation),
			distanceKm: distanceKm ?? sql<null>`null`,
			...rating
		})
		.from(serviceListing)
		.innerJoin(category, eq(serviceListing.categoryId, category.id))
		.innerJoin(user, eq(serviceListing.repairerId, user.id))
		.innerJoin(repairerProfile, eq(repairerProfile.userId, user.id))
		.where(and(...conditions))
		.orderBy(...orderBy)
		.limit(filters.limit ?? 50);
	return rows.map(({ coverPath, coverHasThumb, ...row }) => ({
		...row,
		...coverUrls({ coverPath, coverHasThumb })
	}));
}

/**
 * Repairers matching the search, whether or not they have listings: by the categories and modes
 * of their profile or of one of their public listings. Price sorting uses their lowest "ab" price.
 */
export async function searchRepairers(filters: RepairerSearch) {
	const rating = repairerRatingColumns(user.id);
	const conditions: SQL[] = [
		eq(repairerProfile.enabled, true),
		isNull(user.bannedAt),
		isNull(user.deletedAt)
	];
	// Public listings of this repairer, optionally narrowed further.
	const listingsOf = (extra: SQL[] = []) =>
		sql`exists (select 1 from ${serviceListing} sl where sl.repairer_id = ${user.id}
			and sl.is_active and sl.hidden_at is null ${extra.length ? sql`and ${sql.join(extra, sql` and `)}` : sql``})`;

	const categoryIds = await categoryIdsFor(filters.categorySlug);
	if (categoryIds) {
		const ids = sql`array[${sql.join(
			categoryIds.map((id) => sql`${id}`),
			sql`, `
		)}]::uuid[]`;
		conditions.push(
			or(
				sql`${repairerProfile.categoryIds} && ${ids}`,
				listingsOf([sql`sl.category_id = any(${ids})`])
			)!
		);
	}

	if (filters.q) {
		const pattern = likePattern(filters.q);
		const text = textCondition(
			filters.q,
			sql`sl.search_vector`,
			sql`(sl.title ilike ${pattern} or sl.description ilike ${pattern})`
		);
		conditions.push(
			or(
				ilike(user.name, pattern),
				ilike(sql`coalesce(${repairerProfile.companyName}, '')`, pattern),
				ilike(sql`coalesce(${repairerProfile.description}, '')`, pattern),
				listingsOf([text.condition])
			)!
		);
	}
	if (filters.handoverModes?.length) {
		conditions.push(sql`${repairerProfile.handoverModes} && ${modesArray(filters.handoverModes)}`);
	}
	if (filters.kind) conditions.push(eq(repairerProfile.kind, filters.kind));
	if (filters.minRating) {
		conditions.push(sql`coalesce(${rating.ratingAverage}, 0) >= ${filters.minRating}`);
	}

	const origin = filters.origin ? pointOf(filters.origin) : null;
	if (origin && filters.radiusKm) {
		const within = sql`ST_DWithin(${repairerLocation}, ${origin}, ${filters.radiusKm * 1000})`;
		conditions.push(
			filters.includeShipping !== false
				? or(within, sql`'shipping' = any(${repairerProfile.handoverModes})`)!
				: within
		);
	}
	const distanceKm = origin
		? sql<number | null>`ST_Distance(${repairerLocation}, ${origin}) / 1000`.mapWith(Number)
		: null;
	const lowestPrice = sql<number | null>`(select min(sl.price_from_cents) from ${serviceListing} sl
		where sl.repairer_id = ${user.id} and sl.is_active and sl.hidden_at is null)`.mapWith(Number);
	const listingCount = sql<number>`(select count(*) from ${serviceListing} sl
		where sl.repairer_id = ${user.id} and sl.is_active and sl.hidden_at is null)`.mapWith(Number);

	const sort = filters.sort ?? 'bewertung';
	const byName = asc(user.name);
	const orderBy =
		sort === 'naechste' && distanceKm
			? [sql`${distanceKm} asc nulls last`, byName]
			: sort === 'preis'
				? [sql`${lowestPrice} asc nulls last`, byName]
				: [sql`${rating.ratingAverage} desc nulls last`, sql`${rating.ratingCount} desc`, byName];

	return db
		.select({
			id: user.id,
			name: user.name,
			image: user.image,
			city: user.city,
			kind: repairerProfile.kind,
			companyName: repairerProfile.companyName,
			handoverModes: repairerProfile.handoverModes,
			lowestPriceCents: lowestPrice,
			listingCount,
			lat: latOf(repairerLocation),
			lng: lngOf(repairerLocation),
			distanceKm: distanceKm ?? sql<null>`null`,
			...rating
		})
		.from(repairerProfile)
		.innerJoin(user, eq(repairerProfile.userId, user.id))
		.where(and(...conditions))
		.orderBy(...orderBy)
		.limit(filters.limit ?? 50);
}
