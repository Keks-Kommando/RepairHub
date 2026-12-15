import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { notification } from '#lib/server/db/schema.ts';
import {
	renderNotification,
	type NotificationContent,
	type NotificationEvent
} from '#lib/notification-content.ts';

type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A way to reach a user. `notify()` hands every notification to each channel in `channels`.
 * In-app is the only one for now. Email (#51) is meant to be added as a second channel that
 * checks the user's email preferences (`emailPreferenceOf`) and sends after the transaction
 * committed, e.g. from rows it reads back, so a rolled-back action never sends an email.
 */
export interface NotificationChannel {
	name: string;
	deliver(executor: Db, userId: string, content: NotificationContent): Promise<void>;
}

const inAppChannel: NotificationChannel = {
	name: 'in-app',
	async deliver(executor, userId, content) {
		const values = {
			userId,
			type: content.type,
			title: content.title,
			body: content.body,
			href: content.href,
			groupKey: content.groupKey
		};
		if (content.once && content.groupKey) {
			const [existing] = await executor
				.select({ id: notification.id })
				.from(notification)
				.where(and(eq(notification.userId, userId), eq(notification.groupKey, content.groupKey)))
				.limit(1);
			if (existing) return;
		}
		if (!content.groupKey) {
			await executor.insert(notification).values(values);
			return;
		}
		// Bundled: while one is unread, the newest text replaces it and the count goes up.
		await executor
			.insert(notification)
			.values(values)
			.onConflictDoUpdate({
				target: [notification.userId, notification.groupKey],
				targetWhere: sql`${notification.readAt} is null and ${notification.groupKey} is not null`,
				set: {
					title: values.title,
					body: values.body,
					href: values.href,
					count: sql`${notification.count} + 1`,
					createdAt: sql`now()`
				}
			});
	}
};

const channels: NotificationChannel[] = [inAppChannel];

/**
 * Tells users about something that happened (#41). Pass the transaction of the action, so the
 * notification only exists if the action went through. Several users can get the same event.
 */
export async function notify(executor: Db, userIds: string | string[], event: NotificationEvent) {
	const content = renderNotification(event);
	for (const userId of new Set([userIds].flat())) {
		for (const channel of channels) await channel.deliver(executor, userId, content);
	}
}

/**
 * Like `notify`, but a failure is only logged: a notification must never undo or block the
 * action it is about (e.g. a payment that Stripe already processed). Runs in a savepoint, because
 * a failed statement would otherwise abort the surrounding transaction.
 */
export async function notifySafely(
	executor: Db,
	userIds: string | string[],
	event: NotificationEvent
) {
	try {
		await executor.transaction((savepoint) => notify(savepoint, userIds, event));
	} catch (e) {
		console.error('Notification failed', event.type, e);
	}
}

export const NOTIFICATION_PAGE_SIZE = 50;

export async function listNotifications(userId: string) {
	return db
		.select({
			id: notification.id,
			type: notification.type,
			title: notification.title,
			body: notification.body,
			href: notification.href,
			count: notification.count,
			readAt: notification.readAt,
			createdAt: notification.createdAt
		})
		.from(notification)
		.where(eq(notification.userId, userId))
		.orderBy(desc(notification.createdAt))
		.limit(NOTIFICATION_PAGE_SIZE);
}

export async function countUnreadNotifications(userId: string): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(notification)
		.where(and(eq(notification.userId, userId), isNull(notification.readAt)));
	return row.n;
}

/** Marks one notification read and returns where it links to; null if it isn't the user's. */
export async function openNotification(userId: string, notificationId: string) {
	const [row] = await db
		.update(notification)
		.set({ readAt: sql`coalesce(${notification.readAt}, now())` })
		.where(and(eq(notification.id, notificationId), eq(notification.userId, userId)))
		.returning({ href: notification.href });
	return row?.href ?? null;
}

export async function markNotificationRead(userId: string, notificationId: string) {
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notification.id, notificationId),
				eq(notification.userId, userId),
				isNull(notification.readAt)
			)
		);
}

export async function markAllNotificationsRead(userId: string) {
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(and(eq(notification.userId, userId), isNull(notification.readAt)));
}

/** Reading a chat also clears its bundled message notification. */
export async function markGroupRead(userId: string, groupKey: string) {
	await db
		.update(notification)
		.set({ readAt: new Date() })
		.where(
			and(
				eq(notification.userId, userId),
				eq(notification.groupKey, groupKey),
				isNull(notification.readAt)
			)
		);
}
