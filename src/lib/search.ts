/**
 * Full-text search for open requests (#27). Postgres does the real work with
 * `websearch_to_tsquery('german', …)`, which understands "phrases", `-ausschluss` and `or`.
 * That function has no prefix matching, so while someone is still typing ("Fahrr") the last
 * word is split off here and searched as a prefix (`to_tsquery('german', 'fahrr:*')`).
 */

/** Shorter last words are searched as whole words: a 1–2 letter prefix matches almost anything. */
export const MIN_PREFIX_LENGTH = 3;

const plainWord = /^[\p{L}\p{N}]+$/u;

/** The search text from the URL. Postgres refuses text with a NUL character (`?q=%00`). */
export const readSearchText = (params: URLSearchParams) =>
	(params.get('q') ?? '').replaceAll('\0', '').trim();

export type SearchParts = {
	/** Goes to `websearch_to_tsquery`. */
	words: string;
	/** Only letters and digits, safe to put into `to_tsquery` with `:*`; null = no prefix part. */
	prefix: string | null;
};

export function splitSearchQuery(input: string): SearchParts {
	const q = input.trim().replace(/\s+/g, ' ');
	const tokens = q.split(' ');
	const last = tokens.at(-1) ?? '';
	const beforeLast = tokens.at(-2)?.toLowerCase();

	const canPrefix =
		plainWord.test(last) &&
		last.length >= MIN_PREFIX_LENGTH &&
		// Inside an open "phrase …" the last word belongs to the phrase.
		(q.match(/"/g)?.length ?? 0) % 2 === 0 &&
		// "Display or Akku" is an alternative; ANDing a prefix would change its meaning.
		last.toLowerCase() !== 'or' &&
		beforeLast !== 'or';

	if (!canPrefix) return { words: q, prefix: null };
	return { words: tokens.slice(0, -1).join(' '), prefix: last };
}
