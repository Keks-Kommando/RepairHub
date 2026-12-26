import { handoverModes, type HandoverMode } from '#lib/handover.ts';
import { handoverParams } from '#lib/request-filters.ts';

/**
 * Filters of "Reparateur finden" (#34, Technical.md 3.11), read from the URL query like the
 * request search, so a search can be shared. Category, keyword, PLZ and radius use the same
 * parameter names as /anfragen.
 */

export const repairerSortOptions = {
	relevanz: 'Beste Treffer',
	bewertung: 'Beste Bewertung',
	naechste: 'Nächste zuerst',
	preis: 'Günstigster Preis'
} as const;
export type RepairerSort = keyof typeof repairerSortOptions;

/** Minimum average rating choices; the value is the URL value too. */
export const MIN_RATING_OPTIONS = [3, 4, 4.5] as const;

export const kindParams = { privat: 'private', gewerblich: 'business' } as const;
export type KindParam = keyof typeof kindParams;

/** What the result list shows: one card per listing, or one per repairer. */
export type RepairerView = 'leistungen' | 'reparateure';

export type RepairerFilters = {
	show: RepairerView;
	handoverModes: HandoverMode[];
	minRating: number | null;
	kind: 'private' | 'business' | null;
	sort: RepairerSort;
};

export function parseRepairerFilters(params: URLSearchParams): RepairerFilters {
	const modes = params
		.getAll('uebergabe')
		.map((p) => (Object.hasOwn(handoverParams, p) ? handoverParams[p] : undefined))
		.filter((m): m is HandoverMode => m !== undefined);
	const selected = handoverModes.filter((m) => modes.includes(m));

	const rating = Number(params.get('bewertung'));
	const minRating = (MIN_RATING_OPTIONS as readonly number[]).includes(rating) ? rating : null;

	const kindParam = params.get('art') ?? '';
	const kind = Object.hasOwn(kindParams, kindParam) ? kindParams[kindParam as KindParam] : null;

	const show: RepairerView = params.get('zeige') === 'reparateure' ? 'reparateure' : 'leistungen';

	// With a search term the best matches come first, unless another order was chosen. Repairer
	// cards have no text rank, so they fall back to the rating.
	const hasSearch = (params.get('q')?.trim() ?? '') !== '';
	const sortParam = params.get('sortierung') ?? '';
	let sort: RepairerSort = Object.hasOwn(repairerSortOptions, sortParam)
		? (sortParam as RepairerSort)
		: hasSearch
			? 'relevanz'
			: 'bewertung';
	if (sort === 'relevanz' && (!hasSearch || show === 'reparateure')) sort = 'bewertung';

	return {
		show,
		// All modes ticked is the same as none.
		handoverModes: selected.length === handoverModes.length ? [] : selected,
		minRating,
		kind,
		sort
	};
}
