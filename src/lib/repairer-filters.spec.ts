import { describe, expect, it } from 'vitest';
import { parseRepairerFilters } from './repairer-filters.ts';

const parse = (query: string) => parseRepairerFilters(new URLSearchParams(query));

describe('parseRepairerFilters', () => {
	it('shows listings by best rating without filters', () => {
		expect(parse('')).toEqual({
			show: 'leistungen',
			handoverModes: [],
			minRating: null,
			kind: null,
			sort: 'bewertung'
		});
	});

	it('reads modes, rating and kind, and ignores unknown values', () => {
		expect(parse('uebergabe=abgabe&uebergabe=quatsch&bewertung=4&art=gewerblich')).toMatchObject({
			handoverModes: ['dropoff'],
			minRating: 4,
			kind: 'business'
		});
		expect(parse('bewertung=2&art=firma')).toMatchObject({ minRating: null, kind: null });
	});

	it('treats all handover modes ticked as no filter', () => {
		expect(parse('uebergabe=versand&uebergabe=abgabe&uebergabe=vorort').handoverModes).toEqual([]);
	});

	it('sorts by best match with a search term, unless another order was chosen', () => {
		expect(parse('q=fahrrad').sort).toBe('relevanz');
		expect(parse('q=fahrrad&sortierung=preis').sort).toBe('preis');
		expect(parse('sortierung=relevanz').sort).toBe('bewertung');
	});

	it('has no text ranking for repairer cards', () => {
		expect(parse('q=fahrrad&zeige=reparateure')).toMatchObject({
			show: 'reparateure',
			sort: 'bewertung'
		});
	});
});
