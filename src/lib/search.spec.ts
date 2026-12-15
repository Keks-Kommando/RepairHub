import { describe, expect, it } from 'vitest';
import { splitSearchQuery } from './search.ts';

describe('splitSearchQuery', () => {
	it('searches a single word as a prefix', () => {
		expect(splitSearchQuery('Fahrr')).toEqual({ words: '', prefix: 'Fahrr' });
	});

	it('keeps earlier words for the full-word search', () => {
		expect(splitSearchQuery('  iPhone   Displ ')).toEqual({ words: 'iPhone', prefix: 'Displ' });
	});

	it('allows umlauts and digits in the prefix', () => {
		expect(splitSearchQuery('Kühlschr').prefix).toBe('Kühlschr');
		expect(splitSearchQuery('WH1000').prefix).toBe('WH1000');
	});

	it('does not prefix very short words', () => {
		expect(splitSearchQuery('TV')).toEqual({ words: 'TV', prefix: null });
	});

	it('leaves phrases, exclusions and alternatives to websearch', () => {
		for (const q of [
			'"Display gesprungen"',
			'"Display gespr',
			'Lampe -Stehlampe',
			'Display or Akku'
		]) {
			expect(splitSearchQuery(q)).toEqual({ words: q, prefix: null });
		}
	});

	it('does not let special characters into the prefix', () => {
		expect(splitSearchQuery("Lampe a:*|b'").prefix).toBeNull();
		expect(splitSearchQuery('Lampe & x').prefix).toBeNull();
	});

	it('handles an empty query', () => {
		expect(splitSearchQuery('   ')).toEqual({ words: '', prefix: null });
	});
});
