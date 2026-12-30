import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	gte,
	ilike,
	isNull,
	lte,
	ne,
	or,
	inArray,
	sql,
	type SQL
} from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	category,
	hiddenRequest,
	quote,
	repairRequest,
	requestImage,
	savedRequest,
	user
} from '#lib/server/db/schema.ts';
import { DomainError, isUniqueViolation } from '#lib/server/errors.ts';
import { latOf, lngOf, lookupPlz, plzLocation, pointOf, UNKNOWN_PLZ } from '#lib/server/geo.ts';
import { deletePhotos, photoUrl, thumbUrl, verifyNewPhotos } from '#lib/server/storage.ts';
import { canRenewRequest } from '#lib/status.ts';
import {
	MAX_PHOTOS,
	type repairRequestSchema,
	type RequestAdditionInput
} from '#lib/schemas/request.ts';
import type { HandoverMode } from '#lib/handover.ts';
import type { RequestSort } from '#lib/request-filters.ts';
import { splitSearchQuery } from '#lib/search.ts';
import { sizesOf, type PhotoSize } from '#lib/photo-sizes.ts';
import { getListingForDirectRequest } from '#lib/server/listings.ts';
import { notifySafely } from '#lib/server/notifications.ts';
import type { z } from 'zod';

type RequestData = z.output<typeof repairRequestSchema>;

const REQUEST_LIFETIME_DAYS = 30;

export type CategoryGroup = { id: string; name: string; slug: string; children: CategoryGroup[] };

/** All categories as a two-level tree, sorted for dropdowns and filters. */
export async function listCategoryTree(): Promise<CategoryGroup[]> {
	const rows = await db.select().from(category).orderBy(asc(category.sortOrder));
	const toNode = (c: (typeof rows)[number]): CategoryGroup => ({
		id: c.id,
		name: c.name,
		slug: c.slug,
		children: rows.filter((child) => child.parentId === c.id).map(toNode)
	});
	return rows.filter((c) => c.parentId === null).map(toNode);
}

const baseColumns = {
	id: repairRequest.id,
	title: repairRequest.title,
	plz: repairRequest.plz,
	city: repairRequest.city,
	budgetCents: repairRequest.budgetCents,
	handoverModes: repairRequest.handoverModes,
	createdAt: repairRequest.createdAt,
	categoryName: category.name
};

const listColumns = {
	...baseColumns,
	coverPath: sql<string | null>`(
		select ${requestImage.storagePath} from ${requestImage}
		where ${requestImage.requestId} = ${repairRequest.id}
		order by ${requestImage.sortOrder} limit 1
	)`,
	coverHasThumb: sql<boolean>`coalesce((
		select ${requestImage.hasThumb} from ${requestImage}
		where ${requestImage.requestId} = ${repairRequest.id}
		order by ${requestImage.sortOrder} limit 1
	), false)`
};

const noCoverColumns = {
	...baseColumns,
	coverPath: sql<string | null>`null`,
	coverHasThumb: sql<boolean>`false`
};

/** Adds the public URL of the cover photo for request cards: its thumbnail when it has one. */
const withCoverUrl = <T extends { coverPath: string | null; coverHasThumb: boolean }>({
	coverPath,
	coverHasThumb,
	...row
}: T) => ({
	...row,
	coverUrl: coverPath ? thumbUrl(coverPath, coverHasThumb) : null
});

export type DistanceFilter = {
	/** Where to measure from: the centre of a PLZ (see `lookupPlz`). */
	origin: { lat: number; lng: number };
	/** Only requests within this many km; null = everywhere, but still show the distance. */
	radiusKm: number | null;
	/** Requests that can be shipped are shown regardless of distance (Technical.md 3.11). */
	includeShipping: boolean;
};

export async function listOpenRequests(filters: {
	categorySlug?: string;
	q?: string;
	customerId?: string;
	distance?: DistanceFilter;
	/** Requests offering at least one of these handover modes (#26). */
	handoverModes?: HandoverMode[];
	/** A budget range hides requests without a budget. */
	budgetMinCents?: number | null;
	budgetMaxCents?: number | null;
	/** "naechste" needs `distance`, otherwise it falls back to newest. */
	sort?: RequestSort;
	limit?: number;
	/** false: no cover photo (`coverUrl` is null), for the map. */
	withCover?: boolean;
	/**
	 * The swipe stack of this repairer (#62): leaves out their own requests, ones they hid or
	 * saved to the Merkliste, and ones they already have an open or accepted quote on. (Requests an
	 * admin hid after a report are left out of every list.)
	 */
	forRepairerId?: string;
}) {
	const conditions: SQL[] = [
		eq(repairRequest.status, 'open'),
		gt(repairRequest.expiresAt, new Date()),
		// Requests of banned users are hidden (Technical.md 9), and come back on unban.
		isNull(user.bannedAt),
		// Deleting an account closes its requests; this covers ones left open before that did.
		isNull(user.deletedAt),
		// Direct requests (#35) never show up in browse, search or the map; see request-visibility.ts.
		eq(repairRequest.visibility, 'public'),
		// Hidden by an admin after a report (#52): its detail page 404s, so no list shows it either.
		isNull(repairRequest.hiddenAt)
	];

	if (filters.categorySlug) {
		// A top-level category also matches requests in its subcategories. An unknown slug
		// filters nothing. In SQL, so the list needs no extra round trip for the category.
		const slug = filters.categorySlug;
		conditions.push(sql`(
			${repairRequest.categoryId} in (
				select c.id from ${category} c left join ${category} p on p.id = c.parent_id
				where c.slug = ${slug} or p.slug = ${slug})
			or not exists (select 1 from ${category} c where c.slug = ${slug})
		)`);
	}

	if (filters.customerId) conditions.push(eq(repairRequest.customerId, filters.customerId));

	if (filters.forRepairerId) conditions.push(swipeableFor(filters.forRepairerId));

	// German full-text search (#27). A query of only stopwords ("die", "und") has no lexemes;
	// then the old substring match on title and description is used instead.
	let tsQuery: SQL | null = null;
	if (filters.q) {
		const { words, prefix } = splitSearchQuery(filters.q);
		const full = sql`websearch_to_tsquery('german'::regconfig, ${words})`;
		const startsWith = sql`to_tsquery('german'::regconfig, ${prefix + ':*'})`;
		tsQuery = !prefix ? full : words ? sql`(${full} && ${startsWith})` : startsWith;
		const pattern = `%${filters.q.replace(/[%_\\]/g, '\\$&')}%`;
		const substring = or(
			ilike(repairRequest.title, pattern),
			ilike(repairRequest.description, pattern)
		)!;
		conditions.push(
			sql`(case when numnode(${tsQuery}) = 0 then ${substring} else ${repairRequest.searchVector} @@ ${tsQuery} end)`
		);
	}

	if (filters.handoverModes?.length) {
		const modes = sql.join(
			filters.handoverModes.map((m) => sql`${m}`),
			sql`, `
		);
		conditions.push(sql`${repairRequest.handoverModes} && array[${modes}]::handover_mode[]`);
	}
	if (filters.budgetMinCents != null) {
		conditions.push(gte(repairRequest.budgetCents, filters.budgetMinCents));
	}
	if (filters.budgetMaxCents != null) {
		conditions.push(lte(repairRequest.budgetCents, filters.budgetMaxCents));
	}

	const origin = filters.distance ? pointOf(filters.distance.origin) : null;
	const radiusOnly = !!filters.distance?.radiusKm && !filters.distance.includeShipping;
	if (filters.distance?.radiusKm && origin) {
		const within = sql`ST_DWithin(${repairRequest.location}, ${origin}, ${filters.distance.radiusKm * 1000})`;
		conditions.push(
			filters.distance.includeShipping
				? or(within, sql`'shipping' = any(${repairRequest.handoverModes})`)!
				: within
		);
	}

	const limit = filters.limit ?? 50;
	const distanceKm = origin
		? sql<number | null>`ST_Distance(${repairRequest.location}, ${origin}) / 1000`.mapWith(Number)
		: null;
	const newest = desc(repairRequest.createdAt);
	const sort = filters.sort ?? (tsQuery ? 'relevanz' : 'neu');
	// Nearest first over many requests (everywhere, or a radius plus shipping, e.g. the map):
	// only the nearest ones can make the page, found through the location index. A radius
	// alone already limits the rows through that index.
	if (sort === 'naechste' && origin && !radiusOnly) {
		conditions.push(nearEnough(and(...conditions)!, origin, limit));
	}
	// Requests without a location or budget go last; ties are broken by newest.
	const orderBy =
		sort === 'relevanz' && tsQuery
			? [sql`ts_rank(${repairRequest.searchVector}, ${tsQuery}) desc`, newest]
			: sort === 'naechste' && distanceKm
				? [sql`${distanceKm} asc nulls last`, newest]
				: sort === 'budget-hoch'
					? [sql`${repairRequest.budgetCents} desc nulls last`, newest]
					: sort === 'budget-niedrig'
						? [sql`${repairRequest.budgetCents} asc nulls last`, newest]
						: [newest];

	// The map never shows cover photos, so it skips looking them up.
	const columns = filters.withCover === false ? noCoverColumns : listColumns;
	const rows = await db
		.select({
			...columns,
			lat: latOf(repairRequest.location),
			lng: lngOf(repairRequest.location),
			distanceKm: distanceKm ?? sql<null>`null`
		})
		.from(repairRequest)
		.innerJoin(category, eq(repairRequest.categoryId, category.id))
		.innerJoin(user, eq(repairRequest.customerId, user.id))
		.where(and(...conditions))
		.orderBy(...orderBy)
		.limit(limit);
	return rows.map(withCoverUrl);
}

/** The swipe stack's extra conditions, see `forRepairerId`. */
function swipeableFor(repairerId: string): SQL {
	return and(
		ne(repairRequest.customerId, repairerId),
		sql`not exists (select 1 from ${hiddenRequest} h where h.request_id = ${repairRequest.id} and h.user_id = ${repairerId})`,
		sql`not exists (select 1 from ${savedRequest} s where s.request_id = ${repairRequest.id} and s.user_id = ${repairerId})`,
		sql`not exists (select 1 from ${quote} q where q.request_id = ${repairRequest.id} and q.repairer_id = ${repairerId} and (q.status = 'accepted' or (q.status = 'pending' and q.valid_until > now())))`
	)!;
}

/**
 * `<->` (index-assisted nearest neighbour) measures on a sphere, the list sorts by the exact
 * ST_Distance on the spheroid. The two differ by well under 1 % (0.56 % at worst), so a slack
 * of 2 % on top of the sphere distance of the `limit`-th nearest match is sure to hold every
 * row that sorts into the first `limit`, ties included.
 */
const SPHERE_SLACK = 1.02;

/**
 * Keeps only matches near enough to make the first `limit` by distance (and those without a
 * location, which sort last anyway), so the exact distance and the sort only run on those
 * instead of on every match. `where`: the list's own conditions; the result is the same.
 * Fewer matches than `limit`: no cutoff (a distance larger than the earth).
 */
function nearEnough(where: SQL, origin: SQL, limit: number): SQL {
	const location = repairRequest.location;
	const cutoff = sql`(
		select case when count(*) < ${limit} then 1e9 else max(nearest.d) * ${sql.raw(String(SPHERE_SLACK))} + 1 end
		from (
			select ${location} <-> ${origin} as d
			from ${repairRequest}
			inner join ${category} on ${eq(repairRequest.categoryId, category.id)}
			inner join ${user} on ${eq(repairRequest.customerId, user.id)}
			where ${where} and ${location} is not null
			order by ${location} <-> ${origin}
			limit ${limit}
		) nearest
	)`;
	return sql`(${location} is null or ST_DWithin(${location}, ${origin}, ${cutoff}, false))`;
}

async function listPhotos(requestId: string) {
	const rows = await db
		.select({
			path: requestImage.storagePath,
			hasThumb: requestImage.hasThumb,
			width: requestImage.width,
			height: requestImage.height
		})
		.from(requestImage)
		.where(eq(requestImage.requestId, requestId))
		.orderBy(asc(requestImage.sortOrder));
	return rows.map(({ path, hasThumb, width, height }) => ({
		path,
		hasThumb,
		width,
		height,
		url: photoUrl(path),
		thumbUrl: thumbUrl(path, hasThumb)
	}));
}

/** Quotes that count as "the request has quotes": every one except withdrawn ones. */
async function hasQuotes(requestId: string) {
	const [row] = await db
		.select({ n: count() })
		.from(quote)
		.where(and(eq(quote.requestId, requestId), ne(quote.status, 'withdrawn')));
	return row.n > 0;
}

export async function getRequest(id: string) {
	// The photos only need the id, so both queries run at once.
	const [[row], photos] = await Promise.all([
		db
			.select({
				...baseColumns,
				description: repairRequest.description,
				categoryId: repairRequest.categoryId,
				timeframe: repairRequest.timeframe,
				brand: repairRequest.brand,
				model: repairRequest.model,
				status: repairRequest.status,
				expiresAt: repairRequest.expiresAt,
				customerId: repairRequest.customerId,
				customerName: user.name,
				customerBanned: sql<boolean>`${user.bannedAt} is not null`,
				hiddenAt: repairRequest.hiddenAt,
				visibility: repairRequest.visibility,
				targetRepairerId: repairRequest.targetRepairerId,
				serviceListingId: repairRequest.serviceListingId,
				targetRepairerName: sql<
					string | null
				>`(select t.name from ${user} t where t.id = ${repairRequest.targetRepairerId})`
			})
			.from(repairRequest)
			.innerJoin(category, eq(repairRequest.categoryId, category.id))
			.innerJoin(user, eq(repairRequest.customerId, user.id))
			.where(eq(repairRequest.id, id)),
		listPhotos(id)
	]);
	if (!row) return null;
	return { ...row, photos };
}

/** `thumbs`: the photos whose thumbnail is in storage; `sizes`: their pixel size, where known. */
function photoRows(
	requestId: string,
	paths: string[],
	{ thumbs, sizes }: { thumbs: Set<string>; sizes: Map<string, PhotoSize> },
	offset = 0
) {
	return paths.map((storagePath, i) => ({
		requestId,
		storagePath,
		hasThumb: thumbs.has(storagePath),
		width: sizes.get(storagePath)?.width ?? null,
		height: sizes.get(storagePath)?.height ?? null,
		sortOrder: offset + i
	}));
}

type AttachedPhoto = {
	path: string;
	hasThumb: boolean;
	width: number | null;
	height: number | null;
};

/** Thumbnails of the photos already attached plus those of the new ones. */
const thumbsOf = (photos: AttachedPhoto[], fresh: Set<string>) =>
	new Set([...fresh, ...photos.filter((p) => p.hasThumb).map((p) => p.path)]);

/** A photo path can only belong to one request (unique index). */
function rethrowPhotoReuse(error: unknown): never {
	if (isUniqueViolation(error))
		throw new DomainError('Ein Foto gehört schon zu einer anderen Anfrage.');
	throw error;
}

/** Every request needs a known PLZ, so it has a location for distance search. */
async function requireKnownPlz(plz: string) {
	if (!(await lookupPlz(plz))) throw new DomainError(UNKNOWN_PLZ);
}

const requestFields = (input: RequestData) => ({
	categoryId: input.categoryId,
	title: input.title,
	description: input.description,
	brand: input.brand || null,
	model: input.model || null,
	budgetCents: input.budget,
	timeframe: input.timeframe,
	handoverModes: input.handoverModes,
	plz: input.plz,
	city: input.city,
	location: plzLocation(input.plz)
});

const newExpiry = () => new Date(Date.now() + REQUEST_LIFETIME_DAYS * 24 * 60 * 60 * 1000);

/** A direct request (#35): sent from this listing to its repairer only. */
export type DirectTarget = { listingId: string };

export async function createRequest(customerId: string, input: RequestData, direct?: DirectTarget) {
	await requireKnownPlz(input.plz);
	const target = direct ? await resolveDirectTarget(customerId, input, direct) : null;
	const thumbs = await verifyNewPhotos(customerId, input.photos);
	try {
		return await db.transaction(async (tx) => {
			const [created] = await tx
				.insert(repairRequest)
				.values({
					customerId,
					...requestFields(input),
					expiresAt: newExpiry(),
					...(target
						? {
								visibility: 'direct' as const,
								targetRepairerId: target.repairerId,
								serviceListingId: target.listingId
							}
						: {})
				})
				.returning({ id: repairRequest.id });
			await tx
				.insert(requestImage)
				.values(
					photoRows(created.id, input.photos, { thumbs, sizes: sizesOf([], input.photoSizes) })
				);
			if (target) {
				const [customer] = await tx
					.select({ name: user.name })
					.from(user)
					.where(eq(user.id, customerId));
				await notifySafely(tx, target.repairerId, {
					type: 'direct_request',
					requestId: created.id,
					requestTitle: input.title,
					customerName: customer?.name ?? 'Jemand',
					listingTitle: target.listingTitle
				});
			}
			return created;
		});
	} catch (e) {
		rethrowPhotoReuse(e);
	}
}

/**
 * Checks the listing a direct request is sent from: public, not the customer's own, and the
 * request's handover modes are ones the listing offers (else the repairer couldn't quote).
 */
async function resolveDirectTarget(customerId: string, input: RequestData, direct: DirectTarget) {
	const listing = await getListingForDirectRequest(direct.listingId, customerId);
	if (!listing) {
		throw new DomainError(
			'Diese Leistung ist nicht mehr verfügbar. Du kannst eine öffentliche Anfrage stellen.'
		);
	}
	const offered = new Set(listing.handoverModes);
	if (input.handoverModes.some((m) => !offered.has(m))) {
		throw new DomainError('Wähle nur Übergabearten, die diese Leistung anbietet.');
	}
	return { listingId: listing.id, repairerId: listing.repairerId, listingTitle: listing.title };
}

/**
 * The owner's request for editing (Technical.md 3.3): `full` until the first quote, after that
 * the customer can only add a note and photos. Null if it can't be edited at all.
 */
export async function getRequestForEdit(requestId: string, customerId: string) {
	const request = await getRequest(requestId);
	if (!request || request.customerId !== customerId) return null;
	if (request.status !== 'open') return { request, mode: 'locked' as const };
	return { request, mode: (await hasQuotes(requestId)) ? ('addOnly' as const) : ('full' as const) };
}

async function requireEditable(requestId: string, customerId: string) {
	const found = await getRequestForEdit(requestId, customerId);
	if (!found) throw new DomainError('Anfrage nicht gefunden.');
	if (found.mode === 'locked') {
		throw new DomainError('Diese Anfrage kann nicht mehr bearbeitet werden.');
	}
	return found;
}

export async function updateRequest(requestId: string, customerId: string, input: RequestData) {
	const { request, mode } = await requireEditable(requestId, customerId);
	if (mode !== 'full') {
		throw new DomainError(
			'Es gibt schon Angebote. Du kannst nur noch einen Nachtrag und Fotos hinzufügen.'
		);
	}
	await requireKnownPlz(input.plz);
	const known = new Set(request.photos.map((p) => p.path));
	const thumbs = thumbsOf(request.photos, await verifyNewPhotos(customerId, input.photos, known));

	try {
		await db.transaction(async (tx) => {
			await tx
				.update(repairRequest)
				.set(requestFields(input))
				.where(and(eq(repairRequest.id, requestId), eq(repairRequest.status, 'open')));
			// Simplest way to apply removals and the new order: replace all rows.
			await tx.delete(requestImage).where(eq(requestImage.requestId, requestId));
			await tx.insert(requestImage).values(
				photoRows(requestId, input.photos, {
					thumbs,
					sizes: sizesOf(request.photos, input.photoSizes)
				})
			);
		});
	} catch (e) {
		rethrowPhotoReuse(e);
	}
	const kept = new Set(input.photos);
	await deletePhotos([...known].filter((p) => !kept.has(p)));
}

/** After the first quote: a dated note below the description, and more photos. Nothing is removed. */
export async function addToRequest(
	requestId: string,
	customerId: string,
	input: RequestAdditionInput
) {
	const { request } = await requireEditable(requestId, customerId);
	const known = new Set(request.photos.map((p) => p.path));
	const added = input.photos.filter((p) => !known.has(p));
	if (known.size + added.length > MAX_PHOTOS) {
		throw new DomainError(`Höchstens ${MAX_PHOTOS} Fotos pro Anfrage.`);
	}
	const thumbs = await verifyNewPhotos(customerId, added);

	const date = new Date().toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' });
	try {
		await db.transaction(async (tx) => {
			if (input.addendum) {
				await tx
					.update(repairRequest)
					.set({
						description: sql`${repairRequest.description} || ${`\n\nNachtrag vom ${date}:\n${input.addendum}`}`
					})
					.where(eq(repairRequest.id, requestId));
			}
			if (added.length) {
				const sizes = sizesOf(request.photos, input.photoSizes);
				await tx
					.insert(requestImage)
					.values(photoRows(requestId, added, { thumbs, sizes }, known.size));
			}
		});
	} catch (e) {
		rethrowPhotoReuse(e);
	}
}

/**
 * The customer takes the request down (Technical.md 3.3 `closed`). Open quotes are rejected.
 * A request with a running order can't be closed; the order has to be cancelled first.
 */
export async function closeRequest(requestId: string, customerId: string) {
	await db.transaction(async (tx) => {
		const [closed] = await tx
			.update(repairRequest)
			.set({ status: 'closed' })
			.where(
				and(
					eq(repairRequest.id, requestId),
					eq(repairRequest.customerId, customerId),
					inArray(repairRequest.status, ['open', 'expired'])
				)
			)
			.returning({ id: repairRequest.id });
		if (!closed) throw new DomainError('Diese Anfrage kann nicht zurückgezogen werden.');
		await tx
			.update(quote)
			.set({ status: 'rejected' })
			.where(and(eq(quote.requestId, requestId), eq(quote.status, 'pending')));
	});
}

/** Another 30 days from now, once the request has expired or is about to. */
export async function renewRequest(requestId: string, customerId: string) {
	const request = await db.query.repairRequest.findFirst({
		where: and(eq(repairRequest.id, requestId), eq(repairRequest.customerId, customerId))
	});
	if (!request) throw new DomainError('Anfrage nicht gefunden.');
	if (!canRenewRequest(request)) {
		throw new DomainError('Diese Anfrage kann gerade nicht verlängert werden.');
	}
	await db
		.update(repairRequest)
		.set({ status: 'open', expiresAt: newExpiry() })
		.where(
			and(eq(repairRequest.id, requestId), inArray(repairRequest.status, ['open', 'expired']))
		);
}

/** The user's own requests with the number of open quotes, newest first. */
export async function listOwnRequests(customerId: string) {
	return db
		.select({
			id: repairRequest.id,
			title: repairRequest.title,
			status: repairRequest.status,
			expiresAt: repairRequest.expiresAt,
			createdAt: repairRequest.createdAt,
			pendingQuotes: count(quote.id)
		})
		.from(repairRequest)
		.leftJoin(
			quote,
			and(
				eq(quote.requestId, repairRequest.id),
				eq(quote.status, 'pending'),
				gt(quote.validUntil, new Date())
			)
		)
		.where(eq(repairRequest.customerId, customerId))
		.groupBy(repairRequest.id)
		.orderBy(desc(repairRequest.createdAt));
}

/**
 * Direct requests sent to this repairer (#35), newest first, with whether they already quoted.
 * Hidden ones and those of banned customers are left out, like everywhere else.
 */
export async function listDirectRequestsFor(repairerId: string) {
	return db
		.select({
			id: repairRequest.id,
			title: repairRequest.title,
			status: repairRequest.status,
			expiresAt: repairRequest.expiresAt,
			createdAt: repairRequest.createdAt,
			customerName: user.name,
			quoted: sql<boolean>`exists (select 1 from ${quote} q
				where q.request_id = ${repairRequest.id} and q.repairer_id = ${repairerId})`
		})
		.from(repairRequest)
		.innerJoin(user, eq(repairRequest.customerId, user.id))
		.where(
			and(
				eq(repairRequest.visibility, 'direct'),
				eq(repairRequest.targetRepairerId, repairerId),
				isNull(repairRequest.hiddenAt),
				isNull(user.bannedAt)
			)
		)
		.orderBy(desc(repairRequest.createdAt))
		.limit(50);
}
