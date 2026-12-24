import type { PageServerLoad } from './$types';
import { listCategoryTree, listOpenRequests } from '#lib/server/requests.ts';
import { requestSearchFromUrl } from '#lib/server/request-search.ts';

export const load: PageServerLoad = async ({ url, locals }) => {
	const view = url.searchParams.get('ansicht') === 'karte' ? 'karte' : 'liste';
	const search = await requestSearchFromUrl(url, locals.user?.plz);

	const [categories, requests] = await Promise.all([
		listCategoryTree(),
		listOpenRequests({
			...search.listFilters,
			// The map shows more at once than the list.
			limit: view === 'karte' ? 300 : 50,
			withCover: view !== 'karte'
		})
	]);

	return {
		categories,
		requests,
		view,
		origin: search.origin,
		locationError: search.locationError,
		filters: search.filters,
		filterError: search.filterError
	};
};
