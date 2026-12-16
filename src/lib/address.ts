// Which address each side of an order sees (#17, #45). Pure, so it can be tested.
import type { HandoverMode } from '#lib/handover.ts';
import type { OrderStatus } from '#lib/status.ts';

export type PostalAddress = { street: string; houseNumber: string; plz: string; city: string };

/** A user's saved addresses; `shipping` is the separate one for parcels, if they set one. */
export type SavedAddresses = { main: PostalAddress | null; shipping: PostalAddress | null };

/**
 * Addresses are shown from payment until the order is finished. Not before payment (the
 * customer could still back out) and not after completion, cancellation or refund.
 */
export const ADDRESS_VISIBLE_STATUSES: readonly OrderStatus[] = [
	'paid',
	'in_progress',
	'repaired',
	'disputed'
];

export type AddressCard = {
	/** Whose address it is. */
	of: 'customer' | 'repairer';
	/** What it is for, from the viewer's side. */
	purpose: string;
	/** Null when that person hasn't entered it yet. */
	address: PostalAddress | null;
	/** Which kind was used: the parcel address falls back to the main one. */
	kind: 'main' | 'shipping';
};

const parcelAddress = (a: SavedAddresses) => a.shipping ?? a.main;

/**
 * The cards the viewer may see:
 * - Versand: the customer sends the device to the repairer and gets it back, so the customer
 *   sees the repairer's parcel address and the repairer sees the customer's (for the return).
 * - Abgabe vor Ort: the customer brings it, so only the customer sees the repairer's address.
 * - Vor-Ort-Service: the repairer comes, so only the repairer sees the customer's address.
 * Each side only ever gets the other's address; their own is in /profil.
 */
export function addressCardsFor(input: {
	mode: HandoverMode;
	status: OrderStatus;
	viewer: 'customer' | 'repairer';
	customer: SavedAddresses;
	repairer: SavedAddresses;
}): AddressCard[] {
	const { mode, status, viewer, customer, repairer } = input;
	if (!ADDRESS_VISIBLE_STATUSES.includes(status)) return [];

	if (viewer === 'customer') {
		if (mode === 'shipping') {
			return [
				{
					of: 'repairer',
					purpose: 'Hierhin schickst du das Gerät',
					address: parcelAddress(repairer),
					kind: repairer.shipping ? 'shipping' : 'main'
				}
			];
		}
		if (mode === 'dropoff') {
			return [
				{
					of: 'repairer',
					purpose: 'Hier gibst du das Gerät ab',
					address: repairer.main,
					kind: 'main'
				}
			];
		}
		return [];
	}

	if (mode === 'shipping') {
		return [
			{
				of: 'customer',
				purpose: 'Hierhin schickst du das Gerät zurück',
				address: parcelAddress(customer),
				kind: customer.shipping ? 'shipping' : 'main'
			}
		];
	}
	if (mode === 'onsite') {
		return [
			{
				of: 'customer',
				purpose: 'Hier findet die Reparatur statt',
				address: customer.main,
				kind: 'main'
			}
		];
	}
	return [];
}

/** Which of the viewer's OWN addresses the other side needs, to nudge them if it's missing. */
export function ownAddressNeeded(
	mode: HandoverMode,
	viewer: 'customer' | 'repairer'
): 'main' | 'parcel' | null {
	if (mode === 'shipping') return 'parcel';
	if (mode === 'dropoff') return viewer === 'repairer' ? 'main' : null;
	return viewer === 'customer' ? 'main' : null;
}
