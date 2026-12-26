// Background jobs (#49), run once a day by Vercel Cron through /api/cron, or by hand by the super
// admin (Protokoll → "Jetzt ausführen"). Every step is safe to repeat and only touches what is due,
// so a run that is late, doubled or interrupted does no harm.
import { and, eq, gt, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import {
	listingImage,
	messageImage,
	notification,
	order,
	quote,
	repairRequest,
	repairerProfile,
	requestImage
} from '#lib/server/db/schema.ts';
import { deleteStorageObjects, storageBuckets, storageEnabled } from '#lib/server/storage.ts';
import { notify } from '#lib/server/notifications.ts';
import { pruneRateLimits } from '#lib/server/rate-limit.ts';
import { maintainOutbox } from '#lib/server/mail.ts';
import {
	autoConfirmOrder,
	cancelUnpaidOrder,
	releasePayout,
	UNPAID_ORDER_HOURS
} from '#lib/server/orders.ts';
import { logAction } from '#lib/server/superadmin.ts';

/** Orders handled per step and run, so one run stays well inside Vercel's time limit. */
const BATCH = 25;
/** The customer is reminded this many days before an order confirms itself (Technical.md 3.7). */
export const AUTO_CONFIRM_REMINDER_DAYS = 2;
/** Uploaded files without a DB row are removed after this long (left-over uploads). */
export const ORPHAN_MIN_AGE_HOURS = 24;
/** Most orphaned files deleted per run; the rest follow on the next days. */
export const ORPHAN_MAX_DELETES = 300;

export const MAINTENANCE_ACTION = 'Automatische Wartung';

export type MaintenanceResult = {
	requestsExpired: number;
	quotesExpired: number;
	ordersCancelled: number;
	ordersConfirmed: number;
	remindersSent: number;
	payoutsSent: number;
	/** Orphaned files found (all of them) and deleted (at most ORPHAN_MAX_DELETES). */
	orphansFound: number;
	orphansDeleted: number;
	/** Emails sent late from the outbox (#51). */
	emailsSent: number;
	errors: number;
};

/** Runs every job once. `actorId` is the super admin for a manual run, null for the cron job. */
export async function runMaintenance(actorId: string | null = null): Promise<MaintenanceResult> {
	const now = new Date();
	const result: MaintenanceResult = {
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

	// Pages already treat these as expired by date; this makes the stored status match.
	result.requestsExpired = (
		await db
			.update(repairRequest)
			.set({ status: 'expired' })
			.where(and(eq(repairRequest.status, 'open'), lte(repairRequest.expiresAt, now)))
			.returning({ id: repairRequest.id })
	).length;
	result.quotesExpired = (
		await db
			.update(quote)
			.set({ status: 'expired' })
			.where(and(eq(quote.status, 'pending'), lte(quote.validUntil, now)))
			.returning({ id: quote.id })
	).length;

	const each = async (ids: { id: string }[], step: (id: string) => Promise<boolean>) => {
		let done = 0;
		for (const { id } of ids) {
			try {
				if (await step(id)) done++;
			} catch (e) {
				result.errors++;
				console.error('Maintenance step failed for order', id, e);
			}
		}
		return done;
	};

	const unpaidBefore = new Date(now.getTime() - UNPAID_ORDER_HOURS * 60 * 60 * 1000);
	result.ordersCancelled = await each(
		await db
			.select({ id: order.id })
			.from(order)
			.where(and(eq(order.status, 'awaiting_payment'), lte(order.createdAt, unpaidBefore)))
			.limit(BATCH),
		cancelUnpaidOrder
	);

	result.ordersConfirmed = await each(
		await db
			.select({ id: order.id })
			.from(order)
			.where(and(eq(order.status, 'repaired'), lte(order.autoConfirmAt, now)))
			.limit(BATCH),
		autoConfirmOrder
	);

	// Reminder before auto-confirm (#41): due within 2 days and not reminded yet. The daily run
	// can't hit "exactly 2 days before", so every order gets it once somewhere in that window.
	const remindBefore = new Date(now.getTime() + AUTO_CONFIRM_REMINDER_DAYS * 24 * 60 * 60 * 1000);
	const dueSoon = await db
		.select({
			id: order.id,
			customerId: order.customerId,
			autoConfirmAt: order.autoConfirmAt,
			title: repairRequest.title
		})
		.from(order)
		.innerJoin(repairRequest, eq(repairRequest.id, order.requestId))
		.where(
			and(
				eq(order.status, 'repaired'),
				gt(order.autoConfirmAt, now),
				lte(order.autoConfirmAt, remindBefore),
				sql`not exists (select 1 from ${notification} n
					where n.user_id = ${order.customerId} and n.group_key = 'reminder:' || ${order.id})`
			)
		)
		.limit(BATCH);
	result.remindersSent = await each(
		dueSoon.map(({ id }) => ({ id })),
		async (id) => {
			const o = dueSoon.find((d) => d.id === id)!;
			await notify(db, o.customerId, {
				type: 'auto_confirm_reminder',
				orderId: o.id,
				requestTitle: o.title,
				autoConfirmAt: o.autoConfirmAt!
			});
			return true;
		}
	);

	// Payouts that failed earlier (Stripe error) and are not waiting for onboarding anymore.
	result.payoutsSent = await each(
		await db
			.select({ id: order.id })
			.from(order)
			.innerJoin(repairerProfile, eq(repairerProfile.userId, order.repairerId))
			.where(
				and(
					eq(order.status, 'completed'),
					isNotNull(order.stripePaymentIntentId),
					isNull(order.stripeTransferId),
					eq(repairerProfile.stripeStatus, 'active'),
					sql`${repairerProfile.stripeAccountId} is not null`
				)
			)
			.limit(BATCH),
		releasePayout
	);

	try {
		await pruneRateLimits();
	} catch (e) {
		result.errors++;
		console.error('Pruning rate limits failed', e);
	}

	try {
		const orphans = await findOrphanFiles(ORPHAN_MAX_DELETES);
		result.orphansFound = orphans.total;
		for (const { bucket, paths } of orphans.batches) {
			result.orphansDeleted += await deleteStorageObjects(bucket, paths);
		}
	} catch (e) {
		result.errors++;
		console.error('Orphan cleanup failed', e);
	}

	try {
		result.emailsSent = (await maintainOutbox()).sent;
	} catch (e) {
		result.errors++;
		console.error('Email outbox failed', e);
	}

	// The daily run only shows up in the Protokoll when it changed something; a manual one always.
	const changed = Object.values(result).some((n) => n > 0);
	if (changed || actorId) {
		await logAction(actorId, MAINTENANCE_ACTION, actorId ? 'Manuell' : 'Täglicher Cron-Job', {
			Ergebnis: describeMaintenance(result)
		});
	}
	return result;
}

/** One German line for the admin, e.g. "3 Anfragen abgelaufen · 1 Auftrag bestätigt". */
export function describeMaintenance(r: MaintenanceResult): string {
	const parts = [
		[r.requestsExpired, 'Anfrage abgelaufen', 'Anfragen abgelaufen'],
		[r.quotesExpired, 'Angebot abgelaufen', 'Angebote abgelaufen'],
		[r.ordersCancelled, 'unbezahlter Auftrag storniert', 'unbezahlte Aufträge storniert'],
		[r.ordersConfirmed, 'Auftrag automatisch bestätigt', 'Aufträge automatisch bestätigt'],
		[r.remindersSent, 'Erinnerung zur Bestätigung', 'Erinnerungen zur Bestätigung'],
		[r.payoutsSent, 'Auszahlung nachgeholt', 'Auszahlungen nachgeholt'],
		[r.orphansDeleted, 'verwaiste Datei gelöscht', 'verwaiste Dateien gelöscht'],
		[r.emailsSent, 'E-Mail nachgesendet', 'E-Mails nachgesendet'],
		[r.errors, 'Fehler (siehe Server-Logs)', 'Fehler (siehe Server-Logs)']
	] as const;
	const text = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
	if (r.orphansFound > ORPHAN_MAX_DELETES) {
		text.push(
			`${r.orphansFound - ORPHAN_MAX_DELETES} weitere verwaiste Dateien beim nächsten Lauf`
		);
	}
	return text.join(' · ') || 'Nichts zu tun.';
}

// ---------------------------------------------------------------------------
// Orphaned uploads

type OrphanBatch = { bucket: string; paths: string[] };

/**
 * Files in our buckets that are older than 24 hours and have no DB row: photos uploaded for a
 * request form that was never sent, chat images removed before sending. Found in Supabase's own
 * `storage.objects` table, so files and rows are compared in ONE database. A database without it
 * (local Docker, where the files live in the shared Supabase project) finds nothing, so a local
 * run can never delete files that belong to another database's rows.
 */
export async function findOrphanFiles(limit: number) {
	const empty = { total: 0, byBucket: {} as Record<string, number>, batches: [] as OrphanBatch[] };
	if (!storageEnabled) return empty;
	const [{ hasStorage }] = await db.execute<{ hasStorage: boolean }>(
		sql`select to_regclass('storage.objects') is not null as "hasStorage"`
	);
	if (!hasStorage) return empty;

	const age = sql`now() - make_interval(hours => ${ORPHAN_MIN_AGE_HOURS})`;
	// A thumbnail `<uuid>_thumb.<ext>` is in use while its photo `<uuid>.<ext>` is.
	const photoName = sql`regexp_replace(o.name, '_thumb(\\.(webp|jpg))$', '\\1')`;
	const kinds = [
		{
			bucket: storageBuckets.photos,
			// Request photos and listing photos (#33) share the bucket.
			unused: sql`not exists (select 1 from ${requestImage} where ${requestImage.storagePath} = ${photoName})
				and not exists (select 1 from ${listingImage} where ${listingImage.storagePath} = ${photoName})`
		},
		{
			bucket: storageBuckets.chat,
			unused: sql`not exists (select 1 from ${messageImage} where ${messageImage.storagePath} = o.name)`
		}
	];

	const result = { ...empty, byBucket: {} as Record<string, number> };
	let left = limit;
	for (const { bucket, unused } of kinds) {
		const where = sql`o.bucket_id = ${bucket} and o.created_at < ${age} and ${unused}`;
		const [{ n }] = await db.execute<{ n: number }>(
			sql`select count(*)::int as n from storage.objects o where ${where}`
		);
		result.byBucket[bucket] = n;
		result.total += n;
		if (left > 0 && n > 0) {
			const rows = await db.execute<{ name: string }>(
				sql`select o.name from storage.objects o where ${where} order by o.created_at limit ${left}`
			);
			result.batches.push({ bucket, paths: rows.map((r) => r.name) });
			left -= rows.length;
		}
	}
	return result;
}

/** Probelauf for the super admin: only counts, deletes nothing. */
export async function describeOrphans(): Promise<string> {
	const found = await findOrphanFiles(ORPHAN_MAX_DELETES);
	const perBucket = Object.entries(found.byBucket)
		.map(([bucket, n]) => `${n} in „${bucket}“`)
		.join(', ');
	if (!perBucket) {
		return 'Probelauf: Diese Datenbank hat keine Storage-Tabellen (z. B. lokal), es wird nichts geprüft.';
	}
	return `Probelauf: ${found.total} verwaiste Dateien älter als ${ORPHAN_MIN_AGE_HOURS} h (${perBucket}). Der nächste Lauf würde ${Math.min(found.total, ORPHAN_MAX_DELETES)} davon löschen. Nichts gelöscht.`;
}
