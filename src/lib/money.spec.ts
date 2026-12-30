import { describe, it, expect } from 'vitest';
import {
	centsToInput,
	commissionCents,
	formatCents,
	customerTotalCents,
	MAX_AMOUNT_CENTS,
	parseEuroToCents,
	SERVICE_FEE_FIXED_CENTS,
	SERVICE_FEE_RATE_BP,
	serviceFeeCents
} from './money';

describe('parseEuroToCents', () => {
	it('parses German formats', () => {
		expect(parseEuroToCents('49')).toBe(4900);
		expect(parseEuroToCents('49,9')).toBe(4990);
		expect(parseEuroToCents('1.234,50 €')).toBe(123450);
		expect(parseEuroToCents('1.234')).toBe(123400);
		expect(parseEuroToCents('1.234.567')).toBe(123456700);
	});

	it('reads a dot before one or two digits as a decimal point', () => {
		expect(parseEuroToCents('49.90')).toBe(4990);
		expect(parseEuroToCents('49.9')).toBe(4990);
		expect(parseEuroToCents('0.05')).toBe(5);
	});

	it('rejects misplaced separators instead of guessing', () => {
		for (const input of ['12.34,50', '1234.567', '1,234.50', '1.23.456', '5.', '.5']) {
			expect(parseEuroToCents(input), input).toBeNull();
		}
	});

	it('rejects invalid input', () => {
		expect(parseEuroToCents('')).toBeNull();
		expect(parseEuroToCents('abc')).toBeNull();
		expect(parseEuroToCents('1,234')).toBeNull();
		expect(parseEuroToCents('-5')).toBeNull();
	});
});

describe('commissionCents', () => {
	it('takes 3 % of the price', () => {
		expect(commissionCents(8000, 300)).toBe(240);
	});

	it('rounds to whole cents', () => {
		expect(commissionCents(1999, 300)).toBe(60);
		expect(commissionCents(1999, 1000)).toBe(200);
	});
});

describe('formatCents', () => {
	it('formats as German euro', () => {
		expect(formatCents(123450).replace(/\s/g, ' ')).toBe('1.234,50 €');
	});
});

describe('centsToInput', () => {
	it('round-trips through parseEuroToCents', () => {
		for (const cents of [100, 4990, 123456, 5]) {
			expect(parseEuroToCents(centsToInput(cents))).toBe(cents);
		}
		expect(centsToInput(null)).toBe('');
	});
});

describe('amount limit', () => {
	it('stays far below the Postgres integer limit', () => {
		expect(MAX_AMOUNT_CENTS).toBeLessThan(2_147_483_647);
	});
});

describe('serviceFeeCents', () => {
	it('is 1,5 % + 0,25 € by default', () => {
		expect(SERVICE_FEE_RATE_BP).toBe(150);
		expect(SERVICE_FEE_FIXED_CENTS).toBe(25);
	});

	it('matches the business plan example: 80,00 € → 1,45 €, customer pays 81,45 €', () => {
		expect(serviceFeeCents(8000)).toBe(145);
		expect(customerTotalCents({ priceCents: 8000, serviceFeeCents: serviceFeeCents(8000) })).toBe(
			8145
		);
		expect(formatCents(8000 + serviceFeeCents(8000)).replace(/\s/g, ' ')).toBe('81,45 €');
	});

	it('rounds the percentage half up to the cent', () => {
		// 1,5 % of 1,00 € = 1,5 ct → 2 ct
		expect(serviceFeeCents(100)).toBe(2 + 25);
		// 1,5 % of 0,99 € = 1,485 ct → 1 ct
		expect(serviceFeeCents(99)).toBe(1 + 25);
		// 1,5 % of 0,30 € = 0,45 ct → 0 ct; of 0,34 € = 0,51 ct → 1 ct
		expect(serviceFeeCents(30)).toBe(25);
		expect(serviceFeeCents(34)).toBe(26);
		// 1,5 % of 19,99 € = 29,985 ct → 30 ct
		expect(serviceFeeCents(1999)).toBe(55);
	});

	it('is exact for large amounts (no float error)', () => {
		expect(serviceFeeCents(MAX_AMOUNT_CENTS)).toBe(150_000 + 25);
		expect(serviceFeeCents(123_456_78)).toBe(185_185 + 25);
	});

	it('uses a stored rate and fixed part when given', () => {
		expect(serviceFeeCents(8000, 200, 0)).toBe(160);
		expect(serviceFeeCents(8000, 0, 0)).toBe(0);
	});

	it('rejects invalid prices', () => {
		expect(() => serviceFeeCents(-1)).toThrow(RangeError);
		expect(() => serviceFeeCents(1.5)).toThrow(RangeError);
	});

	it('old orders without a fee pay just the price', () => {
		expect(customerTotalCents({ priceCents: 5000, serviceFeeCents: 0 })).toBe(5000);
	});
});
