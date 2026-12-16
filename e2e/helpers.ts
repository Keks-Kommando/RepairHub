import { expect, type Page, type TestInfo } from '@playwright/test';
import postgres from 'postgres';
import { assertLocalDatabase, E2E_DATABASE_URL, PASSWORD, STORAGE_PORT } from './env.ts';

assertLocalDatabase(E2E_DATABASE_URL);

/** Direct access to the E2E database, for setup shortcuts and assertions. */
export const sql = postgres(E2E_DATABASE_URL, { onnotice: () => {}, max: 2 });

/** A unique, never-deliverable address per test run and project (desktop/mobile). */
export function email(prefix: string, info: TestInfo) {
	return `e2e-${prefix}-${info.project.name}-${Date.now().toString(36)}@example.invalid`;
}

/** The flows sign up several accounts from one IP; the per-IP limits are tested on their own. */
export async function resetRateLimits() {
	await sql`delete from rate_limit`;
}

/**
 * Opens a page and waits until it is hydrated. Typing into server-rendered inputs before that
 * gets lost when Svelte takes over (the dev server compiles on first use, so this is slow).
 */
export async function go(page: Page, url: string) {
	await page.goto(url);
	await page.waitForLoadState('networkidle');
}

export async function signUp(page: Page, name: string, address: string) {
	await resetRateLimits();
	await go(page, '/registrieren');
	await page.locator('input[name="name"]').fill(name);
	await page.locator('input[name="email"]').fill(address);
	await page.locator('input[name="password"]').fill(PASSWORD);
	await page.getByRole('button', { name: 'Registrieren' }).click();
	await expect(page).not.toHaveURL(/registrieren/);
}

export async function logIn(page: Page, address: string, password = PASSWORD) {
	await go(page, '/anmelden');
	await page.locator('input[name="email"]').fill(address);
	await page.locator('input[name="password"]').fill(password);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(page).not.toHaveURL(/anmelden/);
}

export async function logOut(page: Page) {
	await page.context().clearCookies();
}

export async function userId(address: string): Promise<string> {
	const [row] = await sql<{ id: string }[]>`select id from "user" where email = ${address}`;
	return row.id;
}

/** Files in the fake storage (e2e/fake-storage.mjs), as "bucket/path". */
export async function storedFiles(): Promise<string[]> {
	const res = await fetch(`http://127.0.0.1:${STORAGE_PORT}/__files`);
	return res.json();
}

export const photoFixture = new URL('./fixtures/photo.webp', import.meta.url).pathname;

/**
 * Shortcut for flows that need an order in a given state without clicking through the whole
 * marketplace again (that path is covered by marketplace.spec.ts): a request by the customer,
 * an accepted quote by the repairer, and the order.
 */
export async function seedOrder(
	customerEmail: string,
	repairerEmail: string,
	status:
		| 'awaiting_payment'
		| 'paid'
		| 'in_progress'
		| 'repaired'
		| 'completed'
		| 'cancelled'
		| 'disputed'
		| 'refunded',
	title: string
) {
	const [customer, repairer] = await Promise.all([userId(customerEmail), userId(repairerEmail)]);
	const [cat] = await sql<{ id: string }[]>`
		select id from category where parent_id is not null order by name limit 1`;
	const [request] = await sql<{ id: string }[]>`
		insert into repair_request (title, description, category_id, customer_id, plz, city,
			handover_modes, expires_at, status)
		values (${title}, 'E2E: Gerät geht nicht mehr an, bitte prüfen.', ${cat.id}, ${customer},
			'10115', 'Berlin', '{shipping}', now() + interval '30 days', 'assigned')
		returning id`;
	const [quote] = await sql<{ id: string }[]>`
		insert into quote (request_id, repairer_id, price_cents, estimated_days, handover_mode,
			message, valid_until, status)
		values (${request.id}, ${repairer}, 8000, 3, 'shipping', 'E2E Angebot', now() + interval '7 days',
			'accepted')
		returning id`;
	const [order] = await sql<{ id: string }[]>`
		insert into "order" (request_id, quote_id, customer_id, repairer_id, price_cents,
			commission_rate_bp, commission_cents, payout_cents, handover_mode, status, paid_at)
		values (${request.id}, ${quote.id}, ${customer}, ${repairer}, 8000, 300, 240, 7760, 'shipping',
			${status}, now())
		returning id`;
	return { requestId: request.id, orderId: order.id };
}
