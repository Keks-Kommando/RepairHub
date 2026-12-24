// Deleting generated accounts with everything they did: the test account pool (#64) and the demo
// data (#61). Takes the database as an argument and imports no app config, so the demo seed
// script (scripts/seed-demo.ts) can use it outside SvelteKit.
import { and, eq, inArray, or } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from '#lib/server/db/schema.ts';

const {
	conversation,
	listingImage,
	message,
	messageImage,
	order,
	quote,
	repairRequest,
	requestImage,
	serviceListing,
	user
} = schema;

export type Db = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Requests that lost their order go back to `open`, with the quotes that order had rejected. */
export async function reopenRequests(tx: Tx, requestIds: string[]) {
	await tx
		.update(repairRequest)
		.set({ status: 'open' })
		.where(and(inArray(repairRequest.id, requestIds), eq(repairRequest.status, 'assigned')));
	await tx
		.update(quote)
		.set({ status: 'pending' })
		.where(and(inArray(quote.requestId, requestIds), eq(quote.status, 'rejected')));
}

/**
 * Deletes these users like a full user wipe each: their requests, quotes, listings, chats, orders
 * (also with people outside the set, whose requests open again), reviews and avatars. Returns the
 * storage files to delete after the commit: request and listing photos, chat images.
 */
export async function deleteUsersInTx(tx: Tx, ids: string[]) {
	if (!ids.length) return { photoPaths: [], chatPaths: [] };

	const ownRequests = tx
		.select({ id: repairRequest.id })
		.from(repairRequest)
		.where(inArray(repairRequest.customerId, ids));
	const requestPhotos = await tx
		.select({ path: requestImage.storagePath })
		.from(requestImage)
		.where(inArray(requestImage.requestId, ownRequests));
	const listingPhotos = await tx
		.select({ path: listingImage.storagePath })
		.from(listingImage)
		.innerJoin(serviceListing, eq(listingImage.listingId, serviceListing.id))
		.where(inArray(serviceListing.repairerId, ids));
	const chatImages = await tx
		.select({ path: messageImage.storagePath })
		.from(messageImage)
		.innerJoin(message, eq(messageImage.messageId, message.id))
		.innerJoin(conversation, eq(message.conversationId, conversation.id))
		.where(or(inArray(conversation.customerId, ids), inArray(conversation.repairerId, ids)));

	// Orders don't cascade with their users, so they go first.
	const orders = await tx
		.select({ id: order.id, requestId: order.requestId, customerId: order.customerId })
		.from(order)
		.where(or(inArray(order.customerId, ids), inArray(order.repairerId, ids)));
	if (orders.length) {
		await tx.delete(order).where(
			inArray(
				order.id,
				orders.map((o) => o.id)
			)
		);
		const reopened = orders.filter((o) => !ids.includes(o.customerId)).map((o) => o.requestId);
		if (reopened.length) await reopenRequests(tx, reopened);
	}
	// Everything else goes with the users through ON DELETE CASCADE.
	await tx.delete(user).where(inArray(user.id, ids));

	return {
		photoPaths: [...requestPhotos, ...listingPhotos].map((r) => r.path),
		chatPaths: chatImages.map((r) => r.path)
	};
}
