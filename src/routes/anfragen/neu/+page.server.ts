import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { readRequestForm, repairRequestSchema } from '#lib/schemas/request.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { limitUser } from '#lib/server/rate-limit.ts';
import { lookupPlz, UNKNOWN_PLZ } from '#lib/server/geo.ts';
import { getOwnProfile } from '#lib/server/profiles.ts';
import { createRequest, listCategoryTree } from '#lib/server/requests.ts';
import { getListingForDirectRequest } from '#lib/server/listings.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { storageEnabled } from '#lib/server/storage.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	// "Anfrage an diesen Reparateur senden" (#35): ?leistung=<listing id> makes it a direct request.
	const listingId = directListingId(event.url.searchParams.get('leistung'));
	const [categories, profile, listing] = await Promise.all([
		listCategoryTree(),
		getOwnProfile(user.id),
		listingId ? getListingForDirectRequest(listingId, user.id) : null
	]);
	// Location from the profile as a starting point; the customer can change it per request.
	return {
		categories,
		defaultPlz: profile?.plz ?? '',
		defaultCity: profile?.city ?? '',
		storageEnabled,
		listingUnavailable: Boolean(listingId && !listing),
		direct: listing && {
			listingId: listing.id,
			title: listing.title,
			categoryId: listing.categoryId,
			handoverModes: listing.handoverModes,
			repairerId: listing.repairerId,
			repairerName: listing.repairerName
		}
	};
};

export const actions: Actions = {
	default: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const raw = readRequestForm(formData);
		const listingId = directListingId(formData.get('listingId')?.toString());
		const parsed = repairRequestSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		}
		if (!(await lookupPlz(parsed.data.plz))) {
			return fail(400, { values: raw, errors: { plz: UNKNOWN_PLZ } });
		}

		let created: { id: string };
		try {
			requireVerifiedEmail(user);
			await limitUser(event, 'request');
			created = await createRequest(user.id, parsed.data, listingId ? { listingId } : undefined);
		} catch (e) {
			return failOnDomainError(e);
		}
		return redirect(303, `/anfragen/${created.id}`);
	}
};

function directListingId(value: string | null | undefined) {
	return value && z.uuid().safeParse(value).success ? value : null;
}
