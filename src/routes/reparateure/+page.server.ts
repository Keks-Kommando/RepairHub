import type { PageServerLoad } from './$types';
import { RADIUS_OPTIONS } from '#lib/geo.ts';
import { parseRepairerFilters } from '#lib/repairer-filters.ts';
import { readSearchText } from '#lib/search.ts';
import { lookupPlz } from '#lib/server/geo.ts';
import { searchListings, searchRepairers } from '#lib/server/listings.ts';
import { listCategoryTree } from '#lib/server/requests.ts';

// "Reparateur finden" (#34, Technical.md 3.11): listings or repairers, with the same location
// handling as /anfragen.
export const load: PageServerLoad = async ({ url, locals }) => {
	const params = url.searchParams;
	const categorySlug = params.get('kategorie') ?? '';
	const q = readSearchText(params);
	const plz = (params.has('plz') ? params.get('plz') : locals.user?.plz)?.trim() ?? '';
	const radius = Number(params.get('umkreis'));
	const radiusKm = (RADIUS_OPTIONS as readonly number[]).includes(radius) ? radius : null;
	const includeShipping = params.get('versand') !== 'nein';
	const filters = parseRepairerFilters(params);

	const origin = plz ? await lookupPlz(plz) : null;
	let locationError = '';
	if (plz && !origin) locationError = 'Diese PLZ kennen wir nicht.';
	else if (radiusKm && !origin) locationError = 'Für die Umkreissuche bitte eine PLZ angeben.';
	else if (filters.sort === 'naechste' && !origin)
		locationError = 'Zum Sortieren nach Entfernung bitte eine PLZ angeben.';

	const search = {
		categorySlug: categorySlug || undefined,
		q: q || undefined,
		handoverModes: filters.handoverModes,
		origin: origin && { lat: origin.lat, lng: origin.lng },
		radiusKm,
		includeShipping,
		minRating: filters.minRating,
		kind: filters.kind,
		sort: filters.sort
	};
	const [categories, listings, repairers] = await Promise.all([
		listCategoryTree(),
		filters.show === 'leistungen' ? searchListings(search) : [],
		filters.show === 'reparateure' ? searchRepairers(search) : []
	]);

	return {
		categories,
		listings,
		repairers,
		origin: origin && { plz: origin.plz, city: origin.city },
		locationError,
		filters: { ...filters, categorySlug, q, plz, radiusKm, includeShipping }
	};
};
