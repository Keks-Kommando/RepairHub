// Flows 1–5 (#58): the marketplace from sign-up to reviews, as two people would click through it.
// Serial: each step builds on the one before. Flows 1–3 also run on the mobile project.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { email, go, photoFixture, signUp, sql, storedFiles } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let customer: { name: string; email: string };
let repairer: { name: string; email: string };
let title: string;
let requestUrl: string;
let orderUrl: string;
let customerPage: Page;
let repairerPage: Page;

const isMobile = () => test.info().project.name === 'mobile';

async function newPage(browser: Browser) {
	const project = test.info().project.use;
	const context = await browser.newContext({
		...('viewport' in project ? { viewport: project.viewport } : {}),
		...('userAgent' in project ? { userAgent: project.userAgent } : {}),
		...('isMobile' in project ? { isMobile: project.isMobile, hasTouch: project.hasTouch } : {}),
		baseURL: project.baseURL,
		locale: 'de-DE'
	});
	return context.newPage();
}

test.beforeAll(async ({ browser }, info) => {
	const run = `${info.project.name}-${Date.now().toString(36)}`;
	customer = { name: 'E2E Kundin Klara', email: email('kundin', info) };
	repairer = { name: 'E2E Reparateur Rolf', email: email('rep', info) };
	title = `E2E Kaffeemaschine tropft ${run}`;
	customerPage = await newPage(browser);
	repairerPage = await newPage(browser);
});

test.afterAll(async () => {
	await customerPage?.context().close();
	await repairerPage?.context().close();
});

test('1 · sign up, profile + address, create a request with a photo', async () => {
	const page = customerPage;
	await signUp(page, customer.name, customer.email);

	await go(page, '/profil');
	const profile = page.locator('form[action="?/profile"]');
	await profile.locator('input[name="plz"]').fill('10115');
	await profile.locator('input[name="city"]').fill('Berlin');
	await profile.getByRole('button', { name: /Speichern/ }).click();
	await expect(profile.getByText(/Gespeichert/)).toBeVisible();

	// Fresh page: the profile save re-renders the forms below with the stored values.
	await go(page, '/profil#adresse');
	const address = page.locator('form#adresse');
	await address.locator('input[name="street"]').fill('Teststraße');
	await address.locator('input[name="houseNumber"]').fill('12a');
	await address.locator('input[name="plz"]').fill('10115');
	await address.locator('input[name="city"]').fill('Berlin');
	await address.getByRole('button', { name: /Speichern/ }).click();
	await expect(address.getByText(/Gespeichert/)).toBeVisible();

	await go(page, '/anfragen/neu');
	await page.locator('input[name="title"]').fill(title);
	const category = page.locator('select[name="categoryId"]');
	await category.selectOption({ index: 1 });
	await page
		.locator('textarea[name="description"]')
		.fill('Die Maschine tropft unten raus, seit gestern. Pumpe klingt normal.');
	await page.locator('input[type="file"]').setInputFiles(photoFixture);
	await expect(page.getByRole('button', { name: /Foto 1 entfernen/ })).toBeVisible();
	await page.locator('input[name="handoverModes"][value="shipping"]').check();
	await page.locator('input[name="budget"]').fill('90');
	await page.getByRole('button', { name: /Anfrage (veröffentlichen|erstellen|senden)/ }).click();

	await expect(page).toHaveURL(/\/anfragen\/[0-9a-f-]{36}$/);
	await expect(page.getByRole('heading', { name: title })).toBeVisible();
	requestUrl = new URL(page.url()).pathname;

	// The photo went to the fake storage, under the customer's own folder.
	const [row] = await sql<{ path: string; width: number | null; height: number | null }[]>`
		select ri.storage_path as path, ri.width, ri.height from request_image ri
		join repair_request r on r.id = ri.request_id where r.title = ${title}`;
	expect(await storedFiles()).toContain(`e2e-request-photos/${row.path}`);
	// Its size (the fixture is 320x240) is stored and reserves the main photo's space.
	expect(row).toMatchObject({ width: 320, height: 240 });
	const main = page.getByRole('img', { name: `Foto 1 von ${title}` });
	await expect(main).toHaveAttribute('width', '320');
	await expect(main).toHaveAttribute('height', '240');
});

test('2 · a second user turns on the repairer profile, finds the request and quotes', async () => {
	const page = repairerPage;
	await signUp(page, repairer.name, repairer.email);

	await go(page, '/profil');
	const form = page.locator('form[action="?/repairer"]');
	await form.locator('input[name="enabled"]').check();
	await form.locator('input[name="kind"][value="private"]').check();
	await form.locator('input[name="categoryIds"]').first().check();
	await form.locator('input[name="handoverModes"][value="shipping"]').check();
	await form.getByRole('button', { name: /Speichern/ }).click();
	await expect(form.getByText(/Gespeichert/)).toBeVisible();

	await go(page, '/profil#adresse');
	const address = page.locator('form#adresse');
	await address.locator('input[name="street"]').fill('Werkstattweg');
	await address.locator('input[name="houseNumber"]').fill('3');
	await address.locator('input[name="plz"]').fill('10117');
	await address.locator('input[name="city"]').fill('Berlin');
	await address.getByRole('button', { name: /Speichern/ }).click();
	await expect(address.getByText(/Gespeichert/)).toBeVisible();

	// Search + filters on /anfragen.
	await go(page, '/anfragen');
	await page.locator('input[name="q"]').fill('Kaffeemaschine tropft');
	await page.locator('input[name="plz"]').fill('10115');
	await page.locator('input[name="q"]').press('Enter');
	await expect(page).toHaveURL(/q=Kaffeemaschine/);
	await page.getByRole('link', { name: title }).first().click();
	await expect(page).toHaveURL(new RegExp(`${requestUrl}$`));

	const quote = page.locator('form[action="?/quote"]');
	await quote.locator('input[name="price"]').fill('75');
	await quote.locator('input[name="estimatedDays"]').fill('4');
	await quote.locator('input[name="handoverMode"][value="shipping"]').check();
	await quote
		.locator('textarea[name="message"]')
		.fill('Klingt nach einer undichten Dichtung. Ich tausche sie und entkalke gleich mit.');
	await quote.getByRole('button', { name: /Angebot (senden|abgeben|schicken)/ }).click();
	await expect(
		page.getByText(/Angebot (gesendet|abgegeben|verschickt)|Dein Angebot/)
	).toBeVisible();
});

test('3 · the customer compares, accepts, the order is paid and addresses are visible', async () => {
	const page = customerPage;
	await go(page, requestUrl);
	await expect(page.getByText('75,00 €').first()).toBeVisible();
	// Service fee on top (1,5 % rounded half up + 0,25 €): 1,125 € → 1,13 € + 0,25 € = 1,38 €.
	await expect(page.getByTestId('quote-total').first()).toContainText(
		/zzgl\. 1,38\s€\s+Servicegebühr \(Käuferschutz\) · du zahlst 76,38\s€/
	);
	await page.getByRole('button', { name: 'Angebot annehmen' }).first().click();
	const confirm = page.getByRole('button', { name: /Annehmen|Verbindlich|Ja/ });
	if (await confirm.count()) await confirm.first().click();

	// Without Stripe the app marks the order as paid right away (its no-payment mode).
	await expect(page).toHaveURL(/\/auftraege\/[0-9a-f-]{36}/);
	orderUrl = new URL(page.url()).pathname;
	await expect(page.getByText(/Bezahlt/).first()).toBeVisible();
	await expect(page.getByText('Servicegebühr (Käuferschutz)')).toBeVisible();
	await expect(page.getByTestId('order-total')).toContainText(/Du zahlst\s*76,38\s€/);

	// Shipping: the customer sees where to send the device, the repairer where to send it back.
	await expect(page.getByText('Hierhin schickst du das Gerät')).toBeVisible();
	await expect(page.locator('address')).toContainText(/Werkstattweg\s+3/);
	await expect(page.locator('address')).not.toContainText('Teststraße');
	await go(repairerPage, orderUrl);
	await expect(repairerPage.getByText('Hierhin schickst du das Gerät zurück')).toBeVisible();
	await expect(repairerPage.locator('address')).toContainText(/Teststraße\s+12a/);
	// The fee isn't the repairer's money: they see price, commission and payout only.
	await expect(repairerPage.getByText('Auszahlung an dich')).toBeVisible();
	await expect(repairerPage.getByText(/Servicegebühr/)).toHaveCount(0);
});

test('4 · chat both ways and the notification bell', async () => {
	test.skip(isMobile(), 'Flows 4–5 run on desktop only.');
	const bell = (page: Page) => page.getByRole('link', { name: /Benachrichtigungen/ });

	await go(repairerPage, orderUrl);
	await repairerPage.getByRole('link', { name: 'Chat', exact: true }).click();
	await expect(repairerPage).toHaveURL(/\/nachrichten\//);
	const chatUrl = new URL(repairerPage.url()).pathname;
	await repairerPage
		.locator('textarea[name="body"]')
		.fill('Hallo! Schick mir die Maschine gerne zu.');
	await repairerPage.getByRole('button', { name: /Senden/ }).click();
	await expect(repairerPage.getByText('Schick mir die Maschine gerne zu.')).toBeVisible();

	await go(customerPage, '/');
	await expect(bell(customerPage)).toHaveAccessibleName(/Benachrichtigungen, [1-9]\d* ungelesen/);
	await go(customerPage, chatUrl);
	await expect(customerPage.getByText('Schick mir die Maschine gerne zu.')).toBeVisible();
	await customerPage.locator('textarea[name="body"]').fill('Mach ich, geht morgen raus.');
	await customerPage.getByRole('button', { name: /Senden/ }).click();
	await expect(customerPage.getByText('Mach ich, geht morgen raus.')).toBeVisible();

	await go(repairerPage, chatUrl);
	await expect(repairerPage.getByText('Mach ich, geht morgen raus.')).toBeVisible();
	await go(repairerPage, '/benachrichtigungen');
	await expect(repairerPage.getByText(/Angebot angenommen|angenommen/).first()).toBeVisible();
});

test('5 · start → repaired → confirmed, then both review', async () => {
	test.skip(isMobile(), 'Flows 4–5 run on desktop only.');
	await go(repairerPage, orderUrl);
	await repairerPage.getByRole('button', { name: 'Gerät erhalten – Reparatur beginnen' }).click();
	await expect(repairerPage.getByText(/In Arbeit|In Reparatur/).first()).toBeVisible();
	await repairerPage.getByRole('button', { name: 'Als repariert markieren' }).click();
	await expect(repairerPage.getByText(/Repariert/).first()).toBeVisible();

	await go(customerPage, orderUrl);
	await customerPage.getByRole('button', { name: 'Reparatur bestätigen' }).click();
	const confirm = customerPage.getByRole('button', { name: /Bestätigen|Ja/ });
	if (await confirm.count()) await confirm.first().click();
	await expect(customerPage.getByText(/Abgeschlossen/).first()).toBeVisible();

	for (const [page, text] of [
		[customerPage, 'Schnell, freundlich, tropft nicht mehr.'],
		[repairerPage, 'Unkompliziert und gut verpackt geschickt.']
	] as const) {
		await go(page, orderUrl);
		const form = page.locator('form[action="?/review"]');
		await form.locator('input[name="rating"][value="5"]').check({ force: true });
		await form.locator('textarea[name="text"]').fill(text);
		await form.getByRole('button', { name: 'Bewertung abgeben' }).click();
		await expect(form).toBeHidden();
	}
	const [{ n }] = await sql<{ n: number }[]>`
		select count(*)::int as n from review rv join "order" o on o.id = rv.order_id
		join repair_request r on r.id = o.request_id where r.title = ${title}`;
	expect(n).toBe(2);
});
