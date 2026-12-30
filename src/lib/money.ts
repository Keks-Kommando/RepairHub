// All amounts are stored as integer cents (see Technical.md 3.8).

const euro = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export function formatCents(cents: number): string {
	return euro.format(cents / 100);
}

/**
 * Highest amount a user can enter (budget, quote price). Amounts are stored as Postgres
 * `integer` cents, which ends at 2 147 483 647 (≈ 21,4 Mio. €); 100.000 € is far below that
 * and far above any real repair.
 */
export const MAX_AMOUNT_CENTS = 100_000_00;

/**
 * Parses user input like "49", "49,90" or "1.234,50" into cents. Returns null if invalid.
 * A dot in front of groups of three digits separates thousands ("1.234" = 1234 €); a single dot
 * with one or two digits after it is a decimal point ("49.90" = 49,90 €, never 4.990 €).
 */
export function parseEuroToCents(input: string): number | null {
	const text = input.trim().replace(/\s|€/g, '');
	const german = /^(\d+|\d{1,3}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(text);
	const match = german ?? /^(\d+)\.(\d{1,2})$/.exec(text);
	if (!match) return null;
	const [, euros, cents = ''] = match;
	return Number(euros.replace(/\./g, '')) * 100 + Number(cents.padEnd(2, '0'));
}

/** Commission in cents, rounded to whole cents. `rateBp` is in basis points (300 = 3 %). */
export function commissionCents(priceCents: number, rateBp: number): number {
	return Math.round((priceCents * rateBp) / 10_000);
}

/** Cents as a value for a form input that `parseEuroToCents` reads back, e.g. "50" or "49,90". */
export function centsToInput(cents: number | null): string {
	if (cents === null) return '';
	return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2).replace('.', ',');
}

/**
 * Customer service fee (Käuferschutz, business plan Kap. 4/6): 1,5 % of the repair price plus
 * 0,25 €, paid by the customer on top of the price, the same for every payment method
 * (§ 270a BGB). The platform keeps it; it is not part of the repairer's payout. Each order stores
 * its own rate and fixed part, so a later change never rewrites old orders.
 */
export const SERVICE_FEE_RATE_BP = 150;
export const SERVICE_FEE_FIXED_CENTS = 25;
/** How the fee is named to the customer (Checkout line, order page, receipts). */
export const SERVICE_FEE_LABEL = 'Servicegebühr (Käuferschutz)';

/**
 * Service fee in cents for a price in cents. Rounding rule: the percentage part is rounded half
 * up to the whole cent (0,5 ct and more goes up), done in integer maths so there are no float
 * errors; then the fixed part is added. Example from the business plan: 80,00 € → 1,20 € + 0,25 €
 * = 1,45 €, so the customer pays 81,45 €.
 */
export function serviceFeeCents(
	priceCents: number,
	rateBp: number = SERVICE_FEE_RATE_BP,
	fixedCents: number = SERVICE_FEE_FIXED_CENTS
): number {
	if (!Number.isInteger(priceCents) || priceCents < 0) {
		throw new RangeError('priceCents must be a non-negative integer');
	}
	return Math.floor((priceCents * rateBp + 5_000) / 10_000) + fixedCents;
}

/** What the customer pays for an order: price plus service fee (0 for orders from before the fee). */
export function customerTotalCents(o: { priceCents: number; serviceFeeCents: number }): number {
	return o.priceCents + o.serviceFeeCents;
}
