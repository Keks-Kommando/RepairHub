// The search of the open requests list, read from the URL. Shared by /anfragen (list and map)
// and the swipe view (#62), so both show the same requests for the same link.
import { lookupPlz } from '#lib/server/geo.ts';
import type { listOpenRequests } from '#lib/server/requests.ts';
import { RADIUS_OPTIONS } from '#lib/geo.ts';
import { parseRequestFilters } from '#lib/request-filters.ts';
import { readSearchText } from '#lib/search.ts';

type ListFilters = Parameters<typeof listOpenRequests>[0];

export async function requestSearchFromUrl(url: URL, profilePlz: string | null | undefined) {
	const params = url.searchParams;
	const categorySlug = params.get('kategorie') ?? '';
	const q = readSearchText(params);

	// Distance is measured from the PLZ in the URL, or else from the user's profile PLZ.
	// An empty `plz=` means "no location", so the profile PLZ isn't forced on anyone.
	const plz = (params.has('plz') ? params.get('plz') : profilePlz)?.trim() ?? '';
	const radius = Number(params.get('umkreis'));
	const radiusKm = (RADIUS_OPTIONS as readonly number[]).includes(radius) ? radius : null;
	// Requests that can be shipped show up regardless of distance, unless the user hides them.
	const includeShipping = params.get('versand') !== 'nein';
	const extra = parseRequestFilters(params);

	const origin = plz ? await lookupPlz(plz) : null;
	let locationError = '';
	if (plz && !origin) locationError = 'Diese PLZ kennen wir nicht.';
	else if (radiusKm && !origin) locationError = 'Für die Umkreissuche bitte eine PLZ angeben.';
	else if (extra.sort === 'naechste' && !origin)
		locationError = 'Zum Sortieren nach Entfernung bitte eine PLZ angeben.';

	const listFilters: ListFilters = {
		categorySlug: categorySlug || undefined,
		q: q || undefined,
		distance: origin ? { origin, radiusKm, includeShipping } : undefined,
		handoverModes: extra.handoverModes,
		budgetMinCents: extra.budgetMinCents,
		budgetMaxCents: extra.budgetMaxCents,
		sort: extra.sort
	};

	return {
		listFilters,
		origin: origin && { plz: origin.plz, city: origin.city, lat: origin.lat, lng: origin.lng },
		locationError,
		filters: {
			categorySlug,
			q,
			plz,
			radiusKm,
			includeShipping,
			handoverModes: extra.handoverModes,
			budgetMin: extra.budgetMinInput,
			budgetMax: extra.budgetMaxInput,
			sort: extra.sort
		},
		filterError: extra.error
	};
}
