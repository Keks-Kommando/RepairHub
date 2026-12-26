// Creates and removes the demo data (#61). Shared by the super admin page (/admin/testdaten) and
// `pnpm seed:demo`, so it gets the database, the pictures and the storage from its caller and
// imports no app config. Every demo account is a test account (`user.is_test`, id `demo-…`) and
// every demo request is marked `is_test`; everything else hangs off those, so the wipe (and the
// existing "Testkonten löschen") removes it completely. Stripe is never called: orders are written
// in their final state, like the no-payment mode the app uses without Stripe.
import { and, eq, inArray, like, sql } from 'drizzle-orm';
import * as schema from '#lib/server/db/schema.ts';
import { thumbPathOf } from '#lib/photo-paths.ts';
import {
	commissionCents,
	SERVICE_FEE_FIXED_CENTS,
	SERVICE_FEE_RATE_BP,
	serviceFeeCents
} from '#lib/money.ts';
import { deleteUsersInTx, type Db, type Tx } from '#lib/server/test-accounts.ts';
import {
	CUSTOMERS,
	DEMO_EMAIL_DOMAIN,
	DEMO_ID_PREFIX,
	DEMO_PHOTO_SIZE,
	LISTINGS,
	REPAIRERS,
	REQUESTS,
	type DemoOrder,
	type DemoPerson,
	type DemoRequest
} from './content.ts';

const {
	category,
	conversation,
	dispute,
	disputeStatement,
	listingImage,
	message,
	order,
	orderEvent,
	quote,
	repairRequest,
	repairerProfile,
	requestImage,
	review,
	serviceListing,
	user,
	userAvatar
} = schema;

/** What the caller provides: the pictures from static/demo/ and the photo bucket. */
export type DemoDeps = {
	/** Bytes of static/demo/<name>.webp (`thumbs/<name>` for a photo's 384 px thumbnail). */
	loadImage: (name: string) => Promise<Uint8Array>;
	/** Puts a WebP file into the public photo bucket. */
	uploadPhoto: (path: string, bytes: Uint8Array) => Promise<void>;
	/** Deletes photos by their own paths, together with their thumbnails. */
	deletePhotos: (paths: string[]) => Promise<void>;
	deleteChatImages: (paths: string[]) => Promise<void>;
};

export type DemoCounts = {
	users: number;
	requests: number;
	quotes: number;
	orders: number;
	listings: number;
	photos: number;
	messages: number;
	reviews: number;
};

// Same rate as orders.ts; each order stores its own.
const COMMISSION_RATE_BP = 300;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const demoUserId = (key: string) => `${DEMO_ID_PREFIX}${key}`;

/** Exactly the demo accounts: generated test users with the demo id prefix. */
const isDemoUser = and(eq(user.isTest, true), like(user.id, `${DEMO_ID_PREFIX}%`))!;

/** Serialises seeding and wiping, so two clicks can't interleave. */
const lockDemo = (tx: Tx) =>
	tx.execute(sql`select pg_advisory_xact_lock(hashtext('repairhub:demo-data'))`);

async function deleteDemoUsers(tx: Tx) {
	const ids = (await tx.select({ id: user.id }).from(user).where(isDemoUser)).map((u) => u.id);
	return { users: ids.length, ...(await deleteUsersInTx(tx, ids)) };
}

/** Removes all demo data and its files. Real users and the other test data stay. */
export async function wipeDemoData(
	db: Db,
	deps: Pick<DemoDeps, 'deletePhotos' | 'deleteChatImages'>
) {
	const removed = await db.transaction(async (tx) => {
		await lockDemo(tx);
		return deleteDemoUsers(tx);
	});
	await deps.deletePhotos(removed.photoPaths);
	await deps.deleteChatImages(removed.chatPaths);
	return { users: removed.users, files: removed.photoPaths.length + removed.chatPaths.length };
}

/**
 * Creates the demo data. Existing demo data is replaced (in the same transaction), so running it
 * twice leaves one set, with dates fresh from now.
 */
export async function seedDemoData(db: Db, deps: DemoDeps, now = new Date()): Promise<DemoCounts> {
	const slugs = [
		...new Set([
			...REQUESTS.map((r) => r.category),
			...LISTINGS.map((l) => l.category),
			...REPAIRERS.flatMap((r) => r.categories)
		])
	];
	const categories = await db
		.select({ id: category.id, slug: category.slug })
		.from(category)
		.where(inArray(category.slug, slugs));
	const categoryId = (slug: string) => {
		const found = categories.find((c) => c.slug === slug);
		if (!found) throw new Error(`Demo data: category "${slug}" is missing`);
		return found.id;
	};
	slugs.forEach(categoryId);

	// Photos first, outside the transaction: uploads can't be rolled back, so on any error below
	// the new files are deleted again.
	const photoJobs: { path: string; name: string }[] = [];
	const photoPath = (ownerId: string, name: string) => {
		const path = `${ownerId}/${crypto.randomUUID()}.webp`;
		photoJobs.push({ path, name });
		return path;
	};
	const listingPhotos = new Map(
		LISTINGS.map((l) => [l.key, l.photos.map((p) => photoPath(demoUserId(l.repairer), p))])
	);
	const requestPhotos = new Map(
		REQUESTS.map((r) => [r.key, r.photos.map((p) => photoPath(demoUserId(r.customer), p))])
	);
	const people: DemoPerson[] = [...CUSTOMERS, ...REPAIRERS];
	const avatars = new Map<string, Uint8Array>();
	try {
		await inBatches(photoJobs, 6, async ({ path, name }) => {
			await deps.uploadPhoto(path, await deps.loadImage(name));
			await deps.uploadPhoto(thumbPathOf(path), await deps.loadImage(`thumbs/${name}`));
		});
		for (const p of people) if (p.avatar) avatars.set(p.key, await deps.loadImage(p.avatar));
	} catch (e) {
		await deps.deletePhotos(photoJobs.map((j) => j.path));
		throw e;
	}

	let old: Awaited<ReturnType<typeof deleteDemoUsers>>;
	let counts: Omit<DemoCounts, 'photos'>;
	try {
		({ old, counts } = await db.transaction(async (tx) => {
			await lockDemo(tx);
			const old = await deleteDemoUsers(tx);
			const counts = await insertDemo(tx, {
				now,
				categoryId,
				avatars,
				listingPhotos,
				requestPhotos
			});
			return { old, counts };
		}));
	} catch (e) {
		await deps.deletePhotos(photoJobs.map((j) => j.path));
		throw e;
	}
	await deps.deletePhotos(old.photoPaths);
	await deps.deleteChatImages(old.chatPaths);
	return { ...counts, photos: photoJobs.length };
}

async function inBatches<T>(items: T[], size: number, run: (item: T) => Promise<void>) {
	for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(run));
}

type Plan = {
	now: Date;
	categoryId: (slug: string) => string;
	avatars: Map<string, Uint8Array>;
	listingPhotos: Map<string, string[]>;
	requestPhotos: Map<string, string[]>;
};

async function insertDemo(tx: Tx, plan: Plan): Promise<Omit<DemoCounts, 'photos'>> {
	const { now, categoryId } = plan;
	const ago = (ms: number) => new Date(now.getTime() - ms);
	// Never in the future, even when a script says "+30 hours" on a fresh request.
	const notAfterNow = (d: Date) => (d > now ? ago(5 * 60 * 1000) : d);
	const cityOf = (plz: string) => sql`(select city from plz where plz = ${plz})`;
	const locationOf = (plz: string) => sql`(select location from plz where plz = ${plz})`;

	// --- Accounts, avatars, repairer profiles
	const people: DemoPerson[] = [...CUSTOMERS, ...REPAIRERS];
	await tx.insert(user).values(
		people.map((p) => {
			const id = demoUserId(p.key);
			const since = ago(p.since * DAY);
			return {
				id,
				name: p.name,
				email: `${p.key}@${DEMO_EMAIL_DOMAIN}`,
				emailVerified: true,
				isTest: true,
				bio: p.bio ?? null,
				plz: p.plz,
				city: cityOf(p.plz),
				image: plan.avatars.has(p.key) ? `/api/avatar/${id}?v=${since.getTime()}` : null,
				createdAt: since,
				updatedAt: since
			};
		})
	);
	const missingCity = await tx
		.select({ id: user.id })
		.from(user)
		.where(and(like(user.id, `${DEMO_ID_PREFIX}%`), sql`${user.city} is null`));
	if (missingCity.length) throw new Error(`Demo data: unknown PLZ for ${missingCity[0].id}`);

	if (plan.avatars.size) {
		await tx.insert(userAvatar).values(
			[...plan.avatars].map(([key, data]) => ({
				userId: demoUserId(key),
				contentType: 'image/webp',
				data
			}))
		);
	}
	await tx.insert(repairerProfile).values(
		REPAIRERS.map((r) => ({
			userId: demoUserId(r.key),
			enabled: true,
			kind: r.kind,
			companyName: r.companyName ?? null,
			description: r.description,
			categoryIds: r.categories.map(categoryId),
			serviceRadiusKm: r.radiusKm,
			handoverModes: r.modes,
			createdAt: ago(r.since * DAY),
			updatedAt: ago(r.since * DAY)
		}))
	);

	// --- Service listings
	const listingIds = new Map(LISTINGS.map((l) => [l.key, crypto.randomUUID()]));
	await tx.insert(serviceListing).values(
		LISTINGS.map((l) => ({
			id: listingIds.get(l.key)!,
			repairerId: demoUserId(l.repairer),
			categoryId: categoryId(l.category),
			title: l.title,
			description: l.description,
			priceFromCents: l.priceFromCents,
			handoverModes: l.modes,
			createdAt: ago(l.ageDays * DAY),
			updatedAt: ago(l.ageDays * DAY)
		}))
	);
	const listingImages = LISTINGS.flatMap((l) =>
		plan.listingPhotos.get(l.key)!.map((storagePath, sortOrder) => ({
			listingId: listingIds.get(l.key)!,
			storagePath,
			hasThumb: true,
			...DEMO_PHOTO_SIZE,
			sortOrder
		}))
	);
	if (listingImages.length) await tx.insert(listingImage).values(listingImages);

	// --- Requests with everything hanging off them
	const counts = {
		users: people.length,
		requests: 0,
		quotes: 0,
		orders: 0,
		listings: LISTINGS.length,
		messages: 0,
		reviews: 0
	};
	for (const r of REQUESTS) {
		const requestId = crypto.randomUUID();
		const created = ago(r.ageDays * DAY + 2 * HOUR);
		const at = (hours: number) => notAfterNow(new Date(created.getTime() + hours * HOUR));
		const customerId = demoUserId(r.customer);
		const listing = r.directFrom ? LISTINGS.find((l) => l.key === r.directFrom) : undefined;
		if (r.directFrom && !listing) throw new Error(`Demo data: unknown listing ${r.directFrom}`);

		await tx.insert(repairRequest).values({
			id: requestId,
			customerId,
			categoryId: categoryId(r.category),
			title: r.title,
			description: r.description,
			brand: r.brand ?? null,
			model: r.model ?? null,
			budgetCents: r.budgetCents ?? null,
			timeframe: r.timeframe,
			handoverModes: r.modes,
			plz: r.plz,
			city: cityOf(r.plz),
			location: locationOf(r.plz),
			status: r.order ? 'assigned' : 'open',
			expiresAt: new Date(created.getTime() + 30 * DAY),
			isTest: true,
			...(listing
				? {
						visibility: 'direct' as const,
						targetRepairerId: demoUserId(listing.repairer),
						serviceListingId: listingIds.get(listing.key)!
					}
				: {}),
			createdAt: created,
			updatedAt: created
		});
		counts.requests++;
		const photos = plan.requestPhotos.get(r.key)!;
		if (photos.length) {
			await tx.insert(requestImage).values(
				photos.map((storagePath, sortOrder) => ({
					requestId,
					storagePath,
					hasThumb: true,
					...DEMO_PHOTO_SIZE,
					sortOrder
				}))
			);
		}

		const quoteIds = r.quotes.map(() => crypto.randomUUID());
		if (r.quotes.length) {
			await tx.insert(quote).values(
				r.quotes.map((q, i) => {
					const quoted = at(q.afterHours);
					return {
						id: quoteIds[i],
						requestId,
						repairerId: demoUserId(q.repairer),
						priceCents: q.priceCents,
						estimatedDays: q.days,
						handoverMode: q.mode,
						includesReturnShipping: q.returnShipping ?? false,
						message: q.message,
						partsNote: q.partsNote ?? null,
						status: !r.order
							? ('pending' as const)
							: i === r.order.quote
								? ('accepted' as const)
								: ('rejected' as const),
						// Open quotes stay valid for a while, whatever the script's dates say.
						validUntil: new Date(Math.max(quoted.getTime() + 7 * DAY, now.getTime() + 5 * DAY)),
						createdAt: quoted,
						updatedAt: quoted
					};
				})
			);
			counts.quotes += r.quotes.length;
		}

		for (const [repairerKey, lines] of Object.entries(r.chats ?? {})) {
			counts.messages += await insertChat(
				tx,
				requestId,
				customerId,
				demoUserId(repairerKey),
				lines,
				at
			);
		}

		if (r.order) {
			counts.reviews += await insertOrder(tx, r, r.order, {
				requestId,
				quoteId: quoteIds[r.order.quote],
				customerId,
				now
			});
			counts.orders++;
		}
	}
	return counts;
}

async function insertChat(
	tx: Tx,
	requestId: string,
	customerId: string,
	repairerId: string,
	lines: NonNullable<DemoRequest['chats']>[string],
	at: (hours: number) => Date
) {
	const times = lines.map(([, hours]) => at(hours));
	const last = times[times.length - 1];
	const [conv] = await tx
		.insert(conversation)
		.values({
			requestId,
			customerId,
			repairerId,
			customerLastReadAt: last,
			repairerLastReadAt: last,
			lastMessageAt: last,
			createdAt: times[0]
		})
		.returning({ id: conversation.id });
	await tx.insert(message).values(
		lines.map(([from, , body], i) => ({
			conversationId: conv.id,
			senderId: from === 'c' ? customerId : repairerId,
			body,
			createdAt: times[i]
		}))
	);
	return lines.length;
}

/** Writes the order with its history; returns the number of reviews written. */
async function insertOrder(
	tx: Tx,
	r: DemoRequest,
	o: DemoOrder,
	ids: { requestId: string; quoteId: string; customerId: string; now: Date }
) {
	const q = r.quotes[o.quote];
	const repairerId = demoUserId(q.repairer);
	const { customerId, now } = ids;
	const paid = new Date(now.getTime() - o.paidDaysAgo * DAY);
	const step = (days: number) => new Date(paid.getTime() + days * DAY);
	const commission = commissionCents(q.priceCents, COMMISSION_RATE_BP);

	// The order's timeline: paid, then work started, repaired, confirmed. Each step that the
	// status reached gets a date and an event.
	const reached = {
		inProgress: o.status !== 'paid',
		repaired: ['repaired', 'completed', 'disputed'].includes(o.status),
		completed: o.status === 'completed'
	};
	const span = o.paidDaysAgo;
	const inProgressAt = step(Math.min(1, span / 3));
	const repairedAt =
		o.status === 'repaired'
			? new Date(now.getTime() - 2 * DAY)
			: step(Math.max(1.5, Math.min(4, span / 3)));
	const completedAt = step(Math.max(2, Math.min(5, span / 2)));

	const [created] = await tx
		.insert(order)
		.values({
			requestId: ids.requestId,
			quoteId: ids.quoteId,
			customerId,
			repairerId,
			priceCents: q.priceCents,
			commissionRateBp: COMMISSION_RATE_BP,
			commissionCents: commission,
			payoutCents: q.priceCents - commission,
			// Same customer service fee (R10) as a real order created today.
			serviceFeeRateBp: SERVICE_FEE_RATE_BP,
			serviceFeeFixedCents: SERVICE_FEE_FIXED_CENTS,
			serviceFeeCents: serviceFeeCents(q.priceCents, SERVICE_FEE_RATE_BP, SERVICE_FEE_FIXED_CENTS),
			handoverMode: q.mode,
			status: o.status,
			outboundTracking: o.outboundTracking ?? null,
			returnTracking: o.returnTracking ?? null,
			paidAt: paid,
			repairedAt: reached.repaired ? repairedAt : null,
			completedAt: reached.completed ? completedAt : null,
			// Seven days after "repariert", like the app; a disputed order has none.
			autoConfirmAt: o.status === 'repaired' ? new Date(repairedAt.getTime() + 7 * DAY) : null,
			createdAt: paid,
			updatedAt: paid
		})
		.returning({ id: order.id });
	const orderId = created.id;

	const events: (typeof orderEvent.$inferInsert)[] = [
		{
			orderId,
			actorId: customerId,
			toStatus: 'paid',
			note: 'Angebot angenommen',
			createdAt: paid
		}
	];
	if (reached.inProgress) {
		events.push({
			orderId,
			actorId: repairerId,
			fromStatus: 'paid',
			toStatus: 'in_progress',
			note: 'Gerät erhalten, Reparatur begonnen',
			createdAt: inProgressAt
		});
	}
	if (reached.repaired) {
		events.push({
			orderId,
			actorId: repairerId,
			fromStatus: 'in_progress',
			toStatus: 'repaired',
			note: o.returnTracking ? `Rücksendung: ${o.returnTracking}` : null,
			createdAt: repairedAt
		});
	}
	if (reached.completed) {
		events.push({
			orderId,
			actorId: customerId,
			fromStatus: 'repaired',
			toStatus: 'completed',
			note: 'Reparatur bestätigt',
			createdAt: completedAt
		});
	}

	if (o.dispute) {
		const opened = new Date(Math.min(repairedAt.getTime() + 3 * DAY, now.getTime() - DAY));
		events.push({
			orderId,
			actorId: customerId,
			fromStatus: 'repaired',
			toStatus: 'disputed',
			note: 'Problem gemeldet',
			createdAt: opened
		});
		const [d] = await tx
			.insert(dispute)
			.values({
				orderId,
				openedBy: customerId,
				reason: o.dispute.reason,
				details: o.dispute.details,
				previousStatus: 'repaired',
				createdAt: opened
			})
			.returning({ id: dispute.id });
		await tx.insert(disputeStatement).values({
			disputeId: d.id,
			authorId: repairerId,
			authorRole: 'repairer',
			body: o.dispute.repairerStatement,
			createdAt: new Date(opened.getTime() + 5 * HOUR)
		});
	}
	await tx.insert(orderEvent).values(events);

	if (!o.reviews) return 0;
	// Both sides reviewed, so both are published (reviews.ts).
	const published = new Date(completedAt.getTime() + DAY);
	await tx.insert(review).values([
		{
			orderId,
			authorId: customerId,
			subjectId: repairerId,
			direction: 'customer_to_repairer' as const,
			rating: o.reviews.customer[0],
			text: o.reviews.customer[1],
			publishedAt: published,
			createdAt: new Date(completedAt.getTime() + 6 * HOUR)
		},
		{
			orderId,
			authorId: repairerId,
			subjectId: customerId,
			direction: 'repairer_to_customer' as const,
			rating: o.reviews.repairer[0],
			text: o.reviews.repairer[1],
			publishedAt: published,
			createdAt: published
		}
	]);
	return 2;
}
