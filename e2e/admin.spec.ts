// Flows 6–7 (#58): a dispute decided by an admin, and a report handled in the admin queue.
// The order is seeded straight into the database (the way there is covered by marketplace.spec.ts).
import { expect, test, type Page } from '@playwright/test';
import { SUPER_ADMIN } from './env.ts';
import { email, go, logIn, seedOrder, signUp, sql, userId } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let customer: string;
let repairer: string;
let admin: Page;
let customerPage: Page;
let repairerPage: Page;

test.beforeAll(async ({ browser }, info) => {
	customer = email('dispute-kunde', info);
	repairer = email('dispute-rep', info);
	customerPage = await browser.newPage();
	repairerPage = await browser.newPage();
	admin = await browser.newPage();
	await signUp(customerPage, 'E2E Kunde Streit', customer);
	await signUp(repairerPage, 'E2E Reparateurin Streit', repairer);
	// The super admin (SUPER_ADMIN_EMAIL of the E2E server) is admin as soon as it logs in.
	const [existing] = await sql`select 1 from "user" where email = ${SUPER_ADMIN.email}`;
	if (existing) await logIn(admin, SUPER_ADMIN.email);
	else await signUp(admin, SUPER_ADMIN.name, SUPER_ADMIN.email);
});

test.afterAll(async () => {
	for (const page of [customerPage, repairerPage, admin]) await page?.close();
});

test('6 · dispute: the customer reports a problem, an admin decides a full refund', async () => {
	const title = `E2E Streitfall Toaster ${Date.now().toString(36)}`;
	const { orderId } = await seedOrder(customer, repairer, 'repaired', title);

	await go(customerPage, `/auftraege/${orderId}`);
	await customerPage.getByText('Problem mit dem Auftrag melden').click();
	await customerPage.locator('select[name="reason"]').selectOption({ index: 1 });
	await customerPage
		.locator('textarea[name="details"]')
		.fill('Der Toaster wird nach der Reparatur gar nicht mehr warm.');
	await customerPage.getByRole('button', { name: 'Problem melden' }).click();
	await expect(customerPage.getByText(/Streitfall|Problem gemeldet/).first()).toBeVisible();

	// The repairer gets a notification and can answer.
	await go(repairerPage, '/benachrichtigungen');
	await expect(repairerPage.getByText(title).first()).toBeVisible();

	await go(admin, '/admin/streitfaelle');
	await admin
		.getByRole('link', { name: new RegExp(title) })
		.first()
		.click();
	await admin.locator('input[name="decision"][value="full_refund"]').check();
	await admin
		.locator('textarea[name="note"]')
		.fill('Gerät funktioniert laut Fotos nicht, deshalb volle Erstattung.');
	await admin.getByRole('button', { name: 'Entscheidung ausführen' }).click();
	await expect(admin.getByText(/Entschieden|entschieden/).first()).toBeVisible();

	const [row] = await sql<{ status: string; refund: number; dispute: string }[]>`
		select o.status, d.refund_cents as refund, d.status as dispute
		from "order" o join dispute d on d.order_id = o.id where o.id = ${orderId}`;
	expect(row).toEqual({ status: 'refunded', refund: 8000, dispute: 'resolved' });

	// The customer sees the outcome on the order.
	await go(customerPage, `/auftraege/${orderId}`);
	await expect(customerPage.getByText(/Erstattet/).first()).toBeVisible();
});

test('7 · report: a user reports a profile, an admin handles it in the queue', async () => {
	const reported = await userId(repairer);
	await go(customerPage, `/nutzer/${reported}`);
	await customerPage.getByRole('button', { name: 'Melden', exact: true }).click();
	const dialog = customerPage.getByRole('dialog');
	await dialog.locator('input[name="reason"]').first().check();
	await dialog
		.locator('textarea[name="details"]')
		.fill('E2E: Will außerhalb der Plattform bezahlt werden.');
	await dialog.getByRole('button', { name: 'Melden', exact: true }).click();
	await expect(dialog.getByText(/Danke|gemeldet/)).toBeVisible();

	await go(admin, '/admin/meldungen');
	await expect(admin.getByRole('link', { name: /Meldungen/ })).toContainText(/\d/);
	const item = admin
		.locator('li, article, tr')
		.filter({ hasText: 'außerhalb der Plattform' })
		.first();
	await item.getByRole('button', { name: 'Erledigt' }).click();
	await expect(admin.getByText('außerhalb der Plattform')).toBeHidden();

	const [report] = await sql<{ status: string }[]>`
		select status from report where target_id = ${reported} order by created_at desc limit 1`;
	expect(report.status).toBe('resolved');
	await go(customerPage, '/benachrichtigungen');
	await expect(customerPage.getByText(/Meldung/).first()).toBeVisible();
});
