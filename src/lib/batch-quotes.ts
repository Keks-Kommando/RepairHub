import { fieldErrors } from '#lib/schemas/form.ts';
import { quoteSchema, type QuoteInput } from '#lib/schemas/quote.ts';

/**
 * Sending several quotes at once from the Merkliste (#63). Every saved request gets its own
 * compact quote form inside one big form; the fields carry the request id as a suffix, e.g.
 * `price:<id>`, and `send` lists the requests that are ticked. Each quote is checked with the
 * same `quoteSchema` as the single quote form on the request page.
 */

export const batchFields = [
	'price',
	'estimatedDays',
	'handoverMode',
	'includesReturnShipping',
	'message',
	'partsNote'
] as const;

export const batchFieldName = (field: (typeof batchFields)[number], requestId: string) =>
	`${field}:${requestId}`;

/** The raw values of one quote, as typed (to put back into the form after an error). */
export type RawQuote = {
	price: string;
	estimatedDays: string;
	handoverMode: string;
	includesReturnShipping: boolean;
	message: string;
	partsNote: string;
};

export type ParsedBatchItem =
	| { requestId: string; values: RawQuote; ok: true; input: QuoteInput }
	| { requestId: string; values: RawQuote; ok: false; errors: Record<string, string> };

/** What happened to one quote of the batch. */
export type BatchResult =
	| { requestId: string; status: 'sent' }
	| { requestId: string; status: 'invalid'; values: RawQuote; errors: Record<string, string> }
	| { requestId: string; status: 'error'; values: RawQuote; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Max. quotes per batch, well inside the hourly quote rate limit. */
export const MAX_BATCH = 20;

/** The ticked requests (unique, valid ids, at most MAX_BATCH) with their parsed quotes. */
export function parseBatchQuotes(form: FormData): ParsedBatchItem[] {
	const ids = [
		...new Set(
			form
				.getAll('send')
				.map(String)
				.filter((id) => UUID.test(id))
		)
	].slice(0, MAX_BATCH);
	return ids.map((requestId) => {
		const get = (f: (typeof batchFields)[number]) =>
			form.get(batchFieldName(f, requestId))?.toString() ?? '';
		const values: RawQuote = {
			price: get('price'),
			estimatedDays: get('estimatedDays'),
			handoverMode: get('handoverMode'),
			includesReturnShipping: get('includesReturnShipping') === 'on',
			message: get('message'),
			partsNote: get('partsNote')
		};
		const parsed = quoteSchema.safeParse(values);
		return parsed.success
			? { requestId, values, ok: true, input: parsed.data }
			: { requestId, values, ok: false, errors: fieldErrors(parsed.error) };
	});
}

/** One line for the screen reader / the summary at the top, e.g. "2 Angebote gesendet, 1 Fehler". */
export function batchSummary(results: BatchResult[]): string {
	const sent = results.filter((r) => r.status === 'sent').length;
	const failed = results.length - sent;
	const parts: string[] = [];
	if (sent) parts.push(`${sent} ${sent === 1 ? 'Angebot' : 'Angebote'} gesendet`);
	if (failed) parts.push(`${failed} nicht gesendet`);
	return parts.join(', ') || 'Keine Angebote ausgewählt.';
}
