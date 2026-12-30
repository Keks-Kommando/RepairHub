import { handoverModes, type HandoverMode } from '#lib/handover.ts';
import { MAX_AMOUNT_CENTS, parseEuroToCents } from '#lib/money.ts';

/**
 * Extra filters and sorting for the open requests list (#26). They live in the URL query, so a
 * search can be shared and works in both list and map view. URL values are German, like the
 * rest of the query (`kategorie`, `umkreis`, …).
 */

/** URL value → handover mode, e.g. `?uebergabe=versand&uebergabe=vorort`. */
export const handoverParams: Record<string, HandoverMode> = {
	versand: 'shipping',
	abgabe: 'dropoff',
	vorort: 'onsite'
};
export const handoverParamOf = Object.fromEntries(
	Object.entries(handoverParams).map(([param, mode]) => [mode, param])
) as Record<HandoverMode, string>;

export const sortOptions = {
	relevanz: 'Beste Treffer',
	neu: 'Neueste zuerst',
	naechste: 'Nächste zuerst',
	'budget-hoch': 'Höchstes Budget',
	'budget-niedrig': 'Niedrigstes Budget'
} as const;
export type RequestSort = keyof typeof sortOptions;

export type RequestListFilters = {
	/** Requests that offer at least one of these modes; empty = all. */
	handoverModes: HandoverMode[];
	budgetMinCents: number | null;
	budgetMaxCents: number | null;
	sort: RequestSort;
	/** The raw inputs, to put back into the form. */
	budgetMinInput: string;
	budgetMaxInput: string;
	error: string;
};

/** No request has a higher budget, and larger numbers don't fit the integer column. */
function budgetCents(input: string): number | null {
	const cents = parseEuroToCents(input);
	return cents === null ? null : Math.min(cents, MAX_AMOUNT_CENTS);
}

export function parseRequestFilters(params: URLSearchParams): RequestListFilters {
	const modes = params
		.getAll('uebergabe')
		.map((p) => (Object.hasOwn(handoverParams, p) ? handoverParams[p] : undefined))
		.filter((m): m is HandoverMode => m !== undefined);
	// All modes ticked is the same as none: no filter.
	const selected = handoverModes.filter((m) => modes.includes(m));
	const handover = selected.length === handoverModes.length ? [] : selected;

	const budgetMinInput = params.get('budget-von')?.trim() ?? '';
	const budgetMaxInput = params.get('budget-bis')?.trim() ?? '';
	let budgetMinCents = budgetMinInput ? budgetCents(budgetMinInput) : null;
	let budgetMaxCents = budgetMaxInput ? budgetCents(budgetMaxInput) : null;

	let error = '';
	if ((budgetMinInput && budgetMinCents === null) || (budgetMaxInput && budgetMaxCents === null)) {
		error = 'Budget bitte als Betrag in Euro angeben, z. B. 50 oder 49,90.';
	} else if (
		budgetMinCents !== null &&
		budgetMaxCents !== null &&
		budgetMinCents > budgetMaxCents
	) {
		// Swapped by mistake: use them the other way round instead of showing nothing.
		[budgetMinCents, budgetMaxCents] = [budgetMaxCents, budgetMinCents];
	}

	// With a search term, the best matches come first unless another order was chosen (#27).
	// Without one there is nothing to rank by.
	const hasSearch = (params.get('q')?.trim() ?? '') !== '';
	const sortParam = params.get('sortierung') ?? '';
	let sort: RequestSort = Object.hasOwn(sortOptions, sortParam)
		? (sortParam as RequestSort)
		: hasSearch
			? 'relevanz'
			: 'neu';
	if (sort === 'relevanz' && !hasSearch) sort = 'neu';

	return {
		handoverModes: handover,
		budgetMinCents,
		budgetMaxCents,
		sort,
		budgetMinInput,
		budgetMaxInput,
		error
	};
}
