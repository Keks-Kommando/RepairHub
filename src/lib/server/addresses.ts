// Private addresses (#17, #45). Read only for the owner (/profil) and for the other side of a
// paid order (addressCardsFor). Never join this into public queries.
import { eq, inArray } from 'drizzle-orm';
import type { PostalAddress, SavedAddresses } from '#lib/address.ts';
import type { AddressInput } from '#lib/schemas/address.ts';
import { db } from '#lib/server/db/index.ts';
import { userAddress } from '#lib/server/db/schema.ts';

type Row = typeof userAddress.$inferSelect;

function toSaved(row: Row | undefined): SavedAddresses {
	const pick = (
		street: string | null,
		houseNumber: string | null,
		plz: string | null,
		city: string | null
	): PostalAddress | null =>
		street && houseNumber && plz && city ? { street, houseNumber, plz, city } : null;
	if (!row) return { main: null, shipping: null };
	return {
		main: pick(row.street, row.houseNumber, row.plz, row.city),
		shipping: pick(row.shippingStreet, row.shippingHouseNumber, row.shippingPlz, row.shippingCity)
	};
}

export async function getOwnAddresses(userId: string): Promise<SavedAddresses> {
	const [row] = await db.select().from(userAddress).where(eq(userAddress.userId, userId));
	return toSaved(row);
}

/** Addresses of several users at once (the two sides of an order). */
export async function getAddressesOf(userIds: string[]): Promise<Map<string, SavedAddresses>> {
	const rows = userIds.length
		? await db.select().from(userAddress).where(inArray(userAddress.userId, userIds))
		: [];
	return new Map(userIds.map((id) => [id, toSaved(rows.find((r) => r.userId === id))]));
}

/** Saves the form; an empty form (and no shipping address) deletes the row. */
export async function saveAddresses(userId: string, input: AddressInput) {
	const or = (value: string) => value || null;
	const values = {
		street: or(input.street),
		houseNumber: or(input.houseNumber),
		plz: or(input.plz),
		city: or(input.city),
		shippingStreet: input.hasShipping ? input.shippingStreet : null,
		shippingHouseNumber: input.hasShipping ? input.shippingHouseNumber : null,
		shippingPlz: input.hasShipping ? input.shippingPlz : null,
		shippingCity: input.hasShipping ? input.shippingCity : null,
		updatedAt: new Date()
	};
	if (!values.street && !input.hasShipping) {
		await deleteAddresses(userId);
		return;
	}
	await db
		.insert(userAddress)
		.values({ userId, ...values })
		.onConflictDoUpdate({ target: userAddress.userId, set: values });
}

export async function deleteAddresses(userId: string) {
	await db.delete(userAddress).where(eq(userAddress.userId, userId));
}
