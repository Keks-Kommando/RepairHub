import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { failOnDomainError } from '#lib/server/errors.ts';
import {
	deleteListing,
	getListingPrerequisites,
	listOwnListings,
	MAX_LISTINGS_PER_REPAIRER,
	setListingActive
} from '#lib/server/listings.ts';
import { listDirectRequestsFor } from '#lib/server/requests.ts';
import { loginUrl } from '#lib/server/redirect.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const [listings, profile, directRequests] = await Promise.all([
		listOwnListings(user.id),
		getListingPrerequisites(user.id),
		listDirectRequestsFor(user.id)
	]);
	return {
		listings,
		profileEnabled: profile.enabled,
		directRequests,
		maxListings: MAX_LISTINGS_PER_REPAIRER
	};
};

const listingId = (form: FormData) => {
	const id = form.get('id')?.toString() ?? '';
	return z.uuid().safeParse(id).success ? id : '';
};

export const actions: Actions = {
	toggle: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const form = await event.request.formData();
		const id = listingId(form);
		if (!id) return fail(400, { message: 'Leistung fehlt.' });
		try {
			await setListingActive(id, user.id, form.get('active') === 'true');
		} catch (e) {
			return failOnDomainError(e);
		}
		return { ok: true };
	},
	delete: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const id = listingId(await event.request.formData());
		if (!id) return fail(400, { message: 'Leistung fehlt.' });
		try {
			await deleteListing(id, user.id);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { deleted: true };
	}
};
