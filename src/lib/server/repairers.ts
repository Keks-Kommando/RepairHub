import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { category, order, repairerProfile, user } from '#lib/server/db/schema.ts';
import type { RepairerProfileInput } from '#lib/schemas/repairer.ts';

/** The repairer part of the own profile; defaults when it was never filled in. */
export async function getOwnRepairerProfile(userId: string) {
	const row = await db.query.repairerProfile.findFirst({
		where: eq(repairerProfile.userId, userId),
		columns: {
			enabled: true,
			kind: true,
			companyName: true,
			vatId: true,
			description: true,
			categoryIds: true,
			serviceRadiusKm: true,
			handoverModes: true
		}
	});
	return (
		row ?? {
			enabled: false,
			kind: 'private' as const,
			companyName: null,
			vatId: null,
			description: null,
			categoryIds: [],
			serviceRadiusKm: null,
			handoverModes: []
		}
	);
}

/** Saves the repairer part (#30). The row may already exist from payout onboarding (#32). */
export async function saveRepairerProfile(userId: string, input: RepairerProfileInput) {
	// Only ids that really are categories, in tree order.
	const categoryIds = input.categoryIds.length
		? (
				await db
					.select({ id: category.id })
					.from(category)
					.where(inArray(category.id, input.categoryIds))
			).map((c) => c.id)
		: [];
	const business = input.kind === 'business';
	const values = {
		enabled: input.enabled,
		kind: input.kind,
		companyName: business ? input.companyName || null : null,
		vatId: business ? input.vatId || null : null,
		description: input.description || null,
		categoryIds,
		serviceRadiusKm: input.serviceRadiusKm,
		handoverModes: input.handoverModes
	};
	await db
		.insert(repairerProfile)
		.values({ userId, ...values })
		.onConflictDoUpdate({ target: repairerProfile.userId, set: values });
}

/** Whether the user has a public repairer page, e.g. to link to it. */
export async function hasRepairerPage(userId: string) {
	const row = await db.query.repairerProfile.findFirst({
		where: and(eq(repairerProfile.userId, userId), eq(repairerProfile.enabled, true)),
		columns: { userId: true }
	});
	return Boolean(row);
}

/**
 * Everything the public repairer page shows (#31): no email and no exact address, only the city.
 * Null if the user has no repairer profile switched on, or the account is gone.
 */
export async function getPublicRepairer(userId: string) {
	const [row] = await db
		.select({
			id: user.id,
			name: user.name,
			image: user.image,
			city: user.city,
			createdAt: user.createdAt,
			bannedAt: user.bannedAt,
			kind: repairerProfile.kind,
			companyName: repairerProfile.companyName,
			description: repairerProfile.description,
			categoryIds: repairerProfile.categoryIds,
			serviceRadiusKm: repairerProfile.serviceRadiusKm,
			handoverModes: repairerProfile.handoverModes
		})
		.from(repairerProfile)
		.innerJoin(user, eq(repairerProfile.userId, user.id))
		.where(
			and(
				eq(repairerProfile.userId, userId),
				eq(repairerProfile.enabled, true),
				isNull(user.deletedAt)
			)
		);
	if (!row) return null;

	const [categories, [completed]] = await Promise.all([
		row.categoryIds.length
			? db
					.select({ id: category.id, name: category.name, slug: category.slug })
					.from(category)
					.where(inArray(category.id, row.categoryIds))
					.orderBy(asc(category.sortOrder))
			: [],
		db
			.select({ n: count() })
			.from(order)
			.where(and(eq(order.repairerId, userId), eq(order.status, 'completed')))
	]);

	const { categoryIds, ...rest } = row;
	void categoryIds; // only needed above, not sent to the page
	return { ...rest, categories, completedOrders: completed.n };
}
