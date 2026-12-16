import { describe, expect, it } from 'vitest';
import { addressCardsFor, ownAddressNeeded, type SavedAddresses } from './address.ts';
import { addressSchema } from './schemas/address.ts';

const home = { street: 'Hauptstr.', houseNumber: '1', plz: '10115', city: 'Berlin' };
const packstation = { street: 'Packstation', houseNumber: '123', plz: '10117', city: 'Berlin' };
const workshop = { street: 'Werkstattweg', houseNumber: '7a', plz: '80331', city: 'München' };
const customer: SavedAddresses = { main: home, shipping: packstation };
const repairer: SavedAddresses = { main: workshop, shipping: null };

const cards = (
	mode: 'shipping' | 'dropoff' | 'onsite',
	viewer: 'customer' | 'repairer',
	status: 'paid' | 'awaiting_payment' | 'completed' | 'repaired' = 'paid'
) => addressCardsFor({ mode, status, viewer, customer, repairer });

describe('who sees which address', () => {
	it('shows nothing before payment or after the order is finished', () => {
		for (const viewer of ['customer', 'repairer'] as const) {
			expect(cards('shipping', viewer, 'awaiting_payment')).toEqual([]);
			expect(cards('shipping', viewer, 'completed')).toEqual([]);
		}
		expect(cards('shipping', 'repairer', 'repaired')).toHaveLength(1);
	});

	it('Versand: each side gets the other side’s parcel address', () => {
		expect(cards('shipping', 'customer')).toEqual([
			expect.objectContaining({ of: 'repairer', address: workshop, kind: 'main' })
		]);
		expect(cards('shipping', 'repairer')).toEqual([
			expect.objectContaining({ of: 'customer', address: packstation, kind: 'shipping' })
		]);
	});

	it('Abgabe: only the customer sees the repairer’s address', () => {
		expect(cards('dropoff', 'customer')).toEqual([
			expect.objectContaining({ of: 'repairer', address: workshop })
		]);
		expect(cards('dropoff', 'repairer')).toEqual([]);
	});

	it('Vor Ort: only the repairer sees the customer’s home address, not the parcel one', () => {
		expect(cards('onsite', 'repairer')).toEqual([
			expect.objectContaining({ of: 'customer', address: home, kind: 'main' })
		]);
		expect(cards('onsite', 'customer')).toEqual([]);
	});

	it('says when the other side has no address yet', () => {
		const none = { main: null, shipping: null };
		const [card] = addressCardsFor({
			mode: 'dropoff',
			status: 'paid',
			viewer: 'customer',
			customer,
			repairer: none
		});
		expect(card.address).toBeNull();
	});

	it('knows which own address the other side needs', () => {
		expect(ownAddressNeeded('shipping', 'customer')).toBe('parcel');
		expect(ownAddressNeeded('dropoff', 'customer')).toBeNull();
		expect(ownAddressNeeded('dropoff', 'repairer')).toBe('main');
		expect(ownAddressNeeded('onsite', 'customer')).toBe('main');
		expect(ownAddressNeeded('onsite', 'repairer')).toBeNull();
	});
});

describe('address form', () => {
	const empty = {
		street: '',
		houseNumber: '',
		plz: '',
		city: '',
		hasShipping: false,
		shippingStreet: '',
		shippingHouseNumber: '',
		shippingPlz: '',
		shippingCity: ''
	};

	it('accepts a full address and an empty form (which removes it)', () => {
		expect(addressSchema.safeParse({ ...empty, ...home }).success).toBe(true);
		expect(addressSchema.safeParse(empty).success).toBe(true);
	});

	it('wants all four parts of an address', () => {
		const result = addressSchema.safeParse({ ...empty, street: 'Hauptstr.', plz: '10115' });
		expect(result.success).toBe(false);
		const paths = result.error!.issues.map((i) => i.path[0]);
		expect(paths).toEqual(['houseNumber', 'city']);
	});

	it('checks the separate shipping address only when it is switched on', () => {
		expect(addressSchema.safeParse({ ...empty, ...home, shippingStreet: 'x' }).success).toBe(true);
		const result = addressSchema.safeParse({ ...empty, ...home, hasShipping: true });
		expect(result.error!.issues.map((i) => i.path[0])).toEqual([
			'shippingStreet',
			'shippingHouseNumber',
			'shippingPlz',
			'shippingCity'
		]);
	});

	it('rejects a wrong PLZ', () => {
		expect(addressSchema.safeParse({ ...empty, ...home, plz: '1011' }).success).toBe(false);
	});
});
