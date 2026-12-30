import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_CENTS } from './money.ts';
import { parseRequestFilters } from './request-filters.ts';

const parse = (query: string) => parseRequestFilters(new URLSearchParams(query));

describe('parseRequestFilters', () => {
	it('has no filters and sorts by newest by default', () => {
		expect(parse('')).toMatchObject({
			handoverModes: [],
			budgetMinCents: null,
			budgetMaxCents: null,
			sort: 'neu',
			error: ''
		});
	});

	it('reads handover modes and ignores unknown values', () => {
		expect(parse('uebergabe=vorort&uebergabe=versand&uebergabe=quatsch').handoverModes).toEqual([
			'shipping',
			'onsite'
		]);
	});

	it('treats all handover modes ticked as no filter', () => {
		expect(parse('uebergabe=versand&uebergabe=abgabe&uebergabe=vorort').handoverModes).toEqual([]);
	});

	it('reads a budget range in euros', () => {
		expect(parse('budget-von=20&budget-bis=49,90')).toMatchObject({
			budgetMinCents: 2000,
			budgetMaxCents: 4990
		});
	});

	it('caps a huge budget, which would not fit the database column', () => {
		expect(parse('budget-von=5&budget-bis=99999999999')).toMatchObject({
			budgetMinCents: 500,
			budgetMaxCents: MAX_AMOUNT_CENTS,
			error: ''
		});
	});

	it('swaps a reversed budget range', () => {
		expect(parse('budget-von=100&budget-bis=20')).toMatchObject({
			budgetMinCents: 2000,
			budgetMaxCents: 10000
		});
	});

	it('reports an invalid budget instead of guessing', () => {
		const f = parse('budget-von=abc');
		expect(f.budgetMinCents).toBeNull();
		expect(f.error).not.toBe('');
	});

	it('sorts by relevance when searching, unless another order was chosen', () => {
		expect(parse('q=Display').sort).toBe('relevanz');
		expect(parse('q=Display&sortierung=budget-hoch').sort).toBe('budget-hoch');
		expect(parse('q=%20%20').sort).toBe('neu');
		expect(parse('sortierung=relevanz').sort).toBe('neu');
	});

	it('falls back to newest for an unknown sort', () => {
		expect(parse('sortierung=naechste').sort).toBe('naechste');
		expect(parse('sortierung=toString').sort).toBe('neu');
	});
});
