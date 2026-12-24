import { z } from 'zod';
import { handoverModes } from '#lib/handover.ts';
import { optionalEuroAmount } from '#lib/schemas/form.ts';

/** Example photos of previous work (Technical.md 3.4): optional, at most 8. */
export const MAX_LISTING_PHOTOS = 8;

// Field rules from Technical.md 3.4, lengths like those of a request.
export const listingSchema = z.object({
	title: z.string().trim().min(5, 'Mindestens 5 Zeichen').max(80, 'Höchstens 80 Zeichen'),
	categoryId: z.uuid('Bitte eine Kategorie wählen'),
	description: z
		.string()
		.trim()
		.min(20, 'Bitte beschreib die Leistung etwas genauer (mind. 20 Zeichen)')
		.max(2000, 'Höchstens 2000 Zeichen'),
	// Empty = "Preis auf Anfrage".
	priceFrom: optionalEuroAmount('Ungültiger Betrag'),
	handoverModes: z.array(z.enum(handoverModes)).min(1, 'Mindestens eine Übergabeart wählen'),
	isActive: z.boolean(),
	photos: z
		.array(z.string().max(200))
		.max(MAX_LISTING_PHOTOS, `Höchstens ${MAX_LISTING_PHOTOS} Fotos`)
		.refine((paths) => new Set(paths).size === paths.length, 'Ein Foto ist doppelt'),
	// `<path>=<w>x<h>` per photo, a layout hint read leniently on the server (src/lib/photo-sizes.ts).
	photoSizes: z.array(z.string().max(220)).max(MAX_LISTING_PHOTOS).optional()
});

export type ListingInput = z.output<typeof listingSchema>;

/** Raw form values, as typed by the repairer or loaded from an existing listing. */
export type ListingFormValues = Omit<ReturnType<typeof readListingForm>, 'photos' | 'photoSizes'>;

export function readListingForm(formData: FormData) {
	const text = (key: string) => formData.get(key)?.toString() ?? '';
	return {
		title: text('title'),
		categoryId: text('categoryId'),
		description: text('description'),
		priceFrom: text('priceFrom'),
		handoverModes: formData.getAll('handoverModes').map(String),
		isActive: formData.get('isActive') === 'on',
		photos: formData.getAll('photos').map(String),
		photoSizes: formData.getAll('photoSizes').map(String)
	};
}
