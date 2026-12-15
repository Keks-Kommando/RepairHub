import { z } from 'zod';
import { handoverModes } from '#lib/handover.ts';

/** Service radius limits in km. Germany is about 900 km long, so 500 covers "almost everywhere". */
export const MAX_SERVICE_RADIUS_KM = 500;
export const MAX_REPAIRER_CATEGORIES = 25;

export const repairerKindLabels = { private: 'Privat', business: 'Gewerblich' } as const;

/**
 * The repairer part of the profile (#30). Turning it off keeps the data, so switching it on again
 * later needs no retyping. The required fields only apply while it is on.
 */
export const repairerProfileSchema = z
	.object({
		enabled: z.boolean(),
		kind: z.enum(['private', 'business'], 'Bitte privat oder gewerblich wählen'),
		companyName: z.string().trim().max(100, 'Höchstens 100 Zeichen'),
		// German USt-IdNr: "DE" and 9 digits. Spaces are allowed while typing and removed here.
		vatId: z
			.string()
			.transform((v) => v.replace(/\s/g, '').toUpperCase())
			.pipe(z.string().regex(/^(DE\d{9})?$/, 'Bitte im Format DE123456789 angeben')),
		description: z.string().trim().max(2000, 'Höchstens 2000 Zeichen'),
		categoryIds: z
			.array(z.uuid())
			.max(MAX_REPAIRER_CATEGORIES, `Höchstens ${MAX_REPAIRER_CATEGORIES} Kategorien`)
			.transform((ids) => [...new Set(ids)]),
		serviceRadiusKm: z
			.string()
			.trim()
			.transform((v, ctx) => {
				if (!v) return null;
				const km = Number(v);
				if (!Number.isInteger(km) || km < 1 || km > MAX_SERVICE_RADIUS_KM) {
					ctx.addIssue({
						code: 'custom',
						message: `Bitte eine ganze Zahl von 1 bis ${MAX_SERVICE_RADIUS_KM} angeben`
					});
					return z.NEVER;
				}
				return km;
			}),
		handoverModes: z.array(z.enum(handoverModes)).transform((modes) => [...new Set(modes)])
	})
	.superRefine((p, ctx) => {
		if (p.kind === 'business' && p.enabled && !p.companyName) {
			ctx.addIssue({
				code: 'custom',
				message: 'Bitte den Firmennamen angeben',
				path: ['companyName']
			});
		}
		if (p.enabled && p.handoverModes.length === 0) {
			ctx.addIssue({
				code: 'custom',
				message: 'Bitte mindestens eine Übergabeart wählen',
				path: ['handoverModes']
			});
		}
		if (p.enabled && p.categoryIds.length === 0) {
			ctx.addIssue({
				code: 'custom',
				message: 'Bitte mindestens eine Kategorie wählen',
				path: ['categoryIds']
			});
		}
	});

export type RepairerProfileInput = z.output<typeof repairerProfileSchema>;
