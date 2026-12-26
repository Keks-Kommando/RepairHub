import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { listingSchema, readListingForm } from '#lib/schemas/listing.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { createListing, getListingPrerequisites } from '#lib/server/listings.ts';
import { listCategoryTree } from '#lib/server/requests.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { storageEnabled } from '#lib/server/storage.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const [categories, profile] = await Promise.all([
		listCategoryTree(),
		getListingPrerequisites(user.id)
	]);
	if (!profile.enabled) redirect(303, '/profil/meine-leistungen');
	return { categories, allowedModes: profile.handoverModes, storageEnabled };
};

export const actions: Actions = {
	default: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const { photos, photoSizes, ...raw } = readListingForm(await event.request.formData());
		const parsed = listingSchema.safeParse({ ...raw, photos, photoSizes });
		if (!parsed.success) return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		try {
			requireVerifiedEmail(user);
			await createListing(user.id, parsed.data);
		} catch (e) {
			return failOnDomainError(e);
		}
		return redirect(303, '/profil/meine-leistungen');
	}
};
