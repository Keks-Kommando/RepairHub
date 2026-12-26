import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { listOpenRequests } from '#lib/server/requests.ts';
import { requestSearchFromUrl } from '#lib/server/request-search.ts';
import {
	hideRequest,
	listSavedRequests,
	saveRequest,
	unhideRequest,
	unsaveRequest
} from '#lib/server/saved-requests.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { loginUrl } from '#lib/server/redirect.ts';

/** Swipe through open requests (#62): one card at a time, same search as /anfragen. */
export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const search = await requestSearchFromUrl(event.url, user.plz);
	const [requests, saved] = await Promise.all([
		listOpenRequests({ ...search.listFilters, forRepairerId: user.id, limit: 50 }),
		listSavedRequests(user.id)
	]);
	return {
		requests,
		saved,
		origin: search.origin,
		locationError: search.locationError,
		filters: search.filters,
		filterError: search.filterError
	};
};

/** The logged-in user and the request id from the form, or a failure to return. */
async function userAndRequest(event: RequestEvent) {
	const user = event.locals.user;
	if (!user) redirect(302, loginUrl(event.url));
	const requestId = (await event.request.formData()).get('requestId')?.toString() ?? '';
	if (!z.uuid().safeParse(requestId).success) return null;
	return { userId: user.id, requestId };
}

const invalid = () => fail(400, { message: 'Ungültige Anfrage.' });

export const actions: Actions = {
	save: async (event) => {
		const ids = await userAndRequest(event);
		if (!ids) return invalid();
		try {
			await saveRequest(ids.userId, ids.requestId);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { saved: ids.requestId };
	},
	hide: async (event) => {
		const ids = await userAndRequest(event);
		if (!ids) return invalid();
		try {
			await hideRequest(ids.userId, ids.requestId);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { hidden: ids.requestId };
	},
	unhide: async (event) => {
		const ids = await userAndRequest(event);
		if (!ids) return invalid();
		await unhideRequest(ids.userId, ids.requestId);
		return { unhidden: ids.requestId };
	},
	unsave: async (event) => {
		const ids = await userAndRequest(event);
		if (!ids) return invalid();
		await unsaveRequest(ids.userId, ids.requestId);
		return { unsaved: ids.requestId };
	}
};
