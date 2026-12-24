import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import { centsToInput } from '#lib/money.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { listingSchema, readListingForm } from '#lib/schemas/listing.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { getListingPrerequisites, getOwnListing, updateListing } from '#lib/server/listings.ts';
import { listCategoryTree } from '#lib/server/requests.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import type { HandoverMode } from '#lib/handover.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	if (!z.uuid().safeParse(event.params.id).success) error(404, 'Leistung nicht gefunden');
	const [listing, categories, profile] = await Promise.all([
		getOwnListing(event.params.id, user.id),
		listCategoryTree(),
		getListingPrerequisites(user.id)
	]);
	if (!listing) error(404, 'Leistung nicht gefunden');
	// Modes the listing still has but the profile dropped stay visible, so they can be unticked.
	const allowedModes = [
		...new Set<HandoverMode>([...profile.handoverModes, ...listing.handoverModes])
	];
	return {
		categories,
		allowedModes,
		hiddenAt: listing.hiddenAt,
		photos: listing.photos,
		values: {
			title: listing.title,
			categoryId: listing.categoryId,
			description: listing.description,
			priceFrom: centsToInput(listing.priceFromCents),
			handoverModes: listing.handoverModes as string[],
			isActive: listing.isActive
		}
	};
};

export const actions: Actions = {
	default: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		if (!z.uuid().safeParse(event.params.id).success) error(404, 'Leistung nicht gefunden');
		const { photos, photoSizes, ...raw } = readListingForm(await event.request.formData());
		const parsed = listingSchema.safeParse({ ...raw, photos, photoSizes });
		if (!parsed.success) return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		try {
			requireVerifiedEmail(user);
			await updateListing(event.params.id, user.id, parsed.data);
		} catch (e) {
			return failOnDomainError(e);
		}
		return redirect(303, '/profil/meine-leistungen');
	}
};
