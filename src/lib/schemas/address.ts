// Private addresses (#17, #45). Never public: only the other side of a paid order sees the one
// address the handover needs (src/lib/address.ts).
import { z } from 'zod';

const part = (max: number) => z.string().trim().max(max, `Höchstens ${max} Zeichen`);

const fields = {
	street: part(100),
	houseNumber: part(10),
	plz: z
		.string()
		.trim()
		.regex(/^(\d{5})?$/, 'Bitte eine gültige PLZ angeben'),
	city: part(80)
};

type Parts = { street: string; houseNumber: string; plz: string; city: string };
const filled = (a: Parts) => [a.street, a.houseNumber, a.plz, a.city].filter(Boolean).length;

export const addressSchema = z
	.object({
		...fields,
		hasShipping: z.boolean(),
		shippingStreet: fields.street,
		shippingHouseNumber: fields.houseNumber,
		shippingPlz: fields.plz,
		shippingCity: fields.city
	})
	.superRefine((a, ctx) => {
		// All four or none: an empty form removes the address.
		const main = filled(a);
		if (main > 0 && main < 4) {
			for (const key of ['street', 'houseNumber', 'plz', 'city'] as const) {
				if (!a[key]) ctx.addIssue({ code: 'custom', path: [key], message: 'Bitte ausfüllen' });
			}
		}
		if (a.hasShipping) {
			const shipping = {
				street: a.shippingStreet,
				houseNumber: a.shippingHouseNumber,
				plz: a.shippingPlz,
				city: a.shippingCity
			};
			for (const [key, value] of Object.entries(shipping)) {
				if (!value) {
					const path = `shipping${key[0].toUpperCase()}${key.slice(1)}`;
					ctx.addIssue({ code: 'custom', path: [path], message: 'Bitte ausfüllen' });
				}
			}
		}
	});

export type AddressInput = z.output<typeof addressSchema>;
