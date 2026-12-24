import { describe, expect, it } from 'vitest';
import { batchFieldName, batchSummary, MAX_BATCH, parseBatchQuotes } from '#lib/batch-quotes.ts';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function quoteFields(form: FormData, id: string, fields: Record<string, string>) {
	for (const [k, v] of Object.entries(fields)) {
		form.set(batchFieldName(k as Parameters<typeof batchFieldName>[0], id), v);
	}
}

const good = {
	price: '49,90',
	estimatedDays: '3',
	handoverMode: 'shipping',
	message: 'Ich tausche die Dichtung aus.'
};

describe('parseBatchQuotes', () => {
	it('parses every ticked request with the normal quote rules', () => {
		const form = new FormData();
		form.append('send', A);
		form.append('send', B);
		quoteFields(form, A, { ...good, includesReturnShipping: 'on' });
		quoteFields(form, B, { ...good, price: 'abc', message: 'kurz' });
		const [a, b] = parseBatchQuotes(form);
		expect(a).toMatchObject({
			requestId: A,
			ok: true,
			input: { price: 4990, estimatedDays: 3, includesReturnShipping: true }
		});
		expect(b.ok).toBe(false);
		if (!b.ok) {
			expect(Object.keys(b.errors).sort()).toEqual(['message', 'price']);
			expect(b.values.price).toBe('abc');
		}
	});

	it('skips unticked requests, bad ids and duplicates, and caps the batch', () => {
		const form = new FormData();
		quoteFields(form, B, good); // not ticked
		form.append('send', A);
		form.append('send', A);
		form.append('send', 'not-a-uuid');
		quoteFields(form, A, good);
		expect(parseBatchQuotes(form).map((i) => i.requestId)).toEqual([A]);

		const many = new FormData();
		for (let i = 0; i < MAX_BATCH + 5; i++) {
			many.append('send', `${String(i).padStart(8, '0')}-1111-4111-8111-111111111111`);
		}
		expect(parseBatchQuotes(many)).toHaveLength(MAX_BATCH);
	});
});

describe('batchSummary', () => {
	it('counts sent and failed quotes', () => {
		const values = { ...good, includesReturnShipping: false, partsNote: '' };
		expect(
			batchSummary([
				{ requestId: A, status: 'sent' },
				{ requestId: B, status: 'sent' }
			])
		).toBe('2 Angebote gesendet');
		expect(
			batchSummary([
				{ requestId: A, status: 'sent' },
				{ requestId: B, status: 'error', values, message: 'x' }
			])
		).toBe('1 Angebot gesendet, 1 nicht gesendet');
		expect(batchSummary([])).toBe('Keine Angebote ausgewählt.');
	});
});
