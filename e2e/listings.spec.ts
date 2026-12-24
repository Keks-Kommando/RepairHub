// #33–35: a repairer offers a service listing, a customer finds it under /reparateure and sends
// a direct request, and only that repairer sees the request and can quote on it.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { email, go, photoFixture, signUp, sql, storedFiles, userId } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let run: string;
let repairer: { name: string; email: string };
let customer: { name: string; email: string };
let other: { name: string; email: string };
let listingTitle: string;
let requestTitle: string;
let listingUrl: string;
let requestUrl: string;
let repairerPage: Page;
let customerPage: Page;
let otherPage: Page;

async function newPage(browser: Browser) {
	const context = await browser.newContext({
		baseURL: test.info().project.use.baseURL,
		locale: 'de-DE'
	});
	return context.newPage();
}

async function becomeRepairer(page: Page, plz: string) {
	await go(page, '/profil');
	const profile = page.locator('form[action="?/profile"]');
	await profile.locator('input[name="plz"]').fill(plz);
	await profile.locator('input[name="city"]').fill('Berlin');
	await profile.getByRole('button', { name: /Speichern/ }).click();
	await expect(profile.getByText(/Gespeichert/)).toBeVisible();

	await go(page, '/profil');
	const form = page.locator('form[action="?/repairer"]');
	await form.locator('input[name="enabled"]').check();
	await form.locator('input[name="kind"][value="private"]').check();
	await form.locator('input[name="categoryIds"]').first().check();
	await form.locator('input[name="handoverModes"][value="shipping"]').check();
	await form.locator('input[name="handoverModes"][value="dropoff"]').check();
	const radius = form.locator('[name="serviceRadiusKm"]');
	if (await radius.count()) await radius.fill('25');
	await form.getByRole('button', { name: /Speichern/ }).click();
	await expect(form.getByText(/Gespeichert/)).toBeVisible();
}

test.beforeAll(async ({ browser }, info) => {
	run = Date.now().toString(36);
	repairer = { name: `E2E Leistungsreparateur ${run}`, email: email('lrep', info) };
	customer = { name: 'E2E Direktkunde Dora', email: email('lkunde', info) };
	other = { name: 'E2E Fremdreparateur Fritz', email: email('lfremd', info) };
	listingTitle = `Displaytausch Wunderphone ${run}`;
	requestTitle = `E2E Display gesprungen ${run}`;
	repairerPage = await newPage(browser);
	customerPage = await newPage(browser);
	otherPage = await newPage(browser);
});

test.afterAll(async () => {
	await repairerPage?.context().close();
	await customerPage?.context().close();
	await otherPage?.context().close();
});

test('1 · a repairer creates a listing with a photo, pauses and reactivates it', async () => {
	const page = repairerPage;
	await signUp(page, repairer.name, repairer.email);
	await becomeRepairer(page, '10117');

	await go(page, '/profil/meine-leistungen');
	await page
		.getByRole('link', { name: /Leistung anlegen/ })
		.first()
		.click();
	await expect(page).toHaveURL(/meine-leistungen\/neu$/);
	await page.waitForLoadState('networkidle');

	await page.locator('input[name="title"]').fill(listingTitle);
	await page.locator('select[name="categoryId"]').selectOption({ index: 1 });
	await page
		.locator('textarea[name="description"]')
		.fill('Ich tausche gesprungene Displays mit Originalteilen, meist am selben Tag.');
	await page.locator('input[name="priceFrom"]').fill('49');
	// Only the modes of the repairer profile are offered.
	await expect(page.locator('input[name="handoverModes"][value="onsite"]')).toHaveCount(0);
	await page.locator('input[name="handoverModes"][value="dropoff"]').check();
	await page.locator('input[type="file"]').setInputFiles(photoFixture);
	await expect(page.getByRole('button', { name: /Foto 1 entfernen/ })).toBeVisible();
	await page.getByRole('button', { name: 'Leistung speichern' }).click();

	await expect(page).toHaveURL(/meine-leistungen$/);
	const row = page.getByTestId('own-listing').filter({ hasText: listingTitle });
	await expect(row).toContainText('ab 49,00 €');
	await expect(row).toContainText('Aktiv');

	const [listing] = await sql<
		{ id: string; path: string; hasThumb: boolean; width: number; height: number }[]
	>`
		select l.id, li.storage_path as path, li.has_thumb as "hasThumb", li.width, li.height
		from service_listing l
		join listing_image li on li.listing_id = l.id where l.title = ${listingTitle}`;
	expect(await storedFiles()).toContain(`e2e-request-photos/${listing.path}`);
	// The browser uploaded a small copy next to it, and the list shows that one.
	const thumb = listing.path.replace(/\.(webp|jpg)$/, '_thumb.$1');
	expect(await storedFiles()).toContain(`e2e-request-photos/${thumb}`);
	expect(listing.hasThumb).toBe(true);
	await expect(row.locator('img')).toHaveAttribute('src', new RegExp(`${thumb.split('/')[1]}$`));
	listingUrl = `/leistungen/${listing.id}`;
	// Its size (the fixture is 320x240) is stored and reserves the main photo's space.
	expect(listing).toMatchObject({ width: 320, height: 240 });

	// Paused listings don't show up in the search.
	await row.getByRole('button', { name: 'Pausieren' }).click();
	await expect(row).toContainText('Pausiert');
	await go(page, `/reparateure?q=${encodeURIComponent(listingTitle)}`);
	await expect(page.getByRole('link', { name: new RegExp(listingTitle) })).toHaveCount(0);

	await go(page, '/profil/meine-leistungen');
	await page
		.getByTestId('own-listing')
		.filter({ hasText: listingTitle })
		.getByRole('button', { name: 'Aktivieren' })
		.click();
	await expect(page.getByTestId('own-listing').filter({ hasText: listingTitle })).toContainText(
		'Aktiv'
	);

	// The stored size is on the detail page's main photo.
	await go(page, listingUrl);
	const main = page.getByRole('img', { name: `Beispielfoto 1 zu ${listingTitle}` });
	await expect(main).toHaveAttribute('width', '320');
	await expect(main).toHaveAttribute('height', '240');
});

test('2 · the listing shows in /reparateure, by keyword and radius, and on the repairer page', async () => {
	const page = customerPage;
	await signUp(page, customer.name, customer.email);

	await go(page, '/reparateure');
	await page.locator('input[name="q"]').fill(`Wunderphone ${run}`);
	await page.locator('input[name="plz"]').fill('10115');
	await page.locator('select[name="umkreis"]').selectOption('10');
	await page.locator('input[name="q"]').press('Enter');
	await expect(page).toHaveURL(/q=Wunderphone/);
	const card = page
		.getByTestId('listing-results')
		.getByRole('link', { name: new RegExp(listingTitle) });
	await expect(card).toBeVisible();
	await expect(card).toContainText('ab 49,00 €');
	await expect(card).toContainText(repairer.name);

	// Far away (Munich), the drop-off-only listing is out of range.
	await go(page, `/reparateure?q=${encodeURIComponent(`Wunderphone ${run}`)}&plz=80331&umkreis=10`);
	await expect(page.getByRole('link', { name: new RegExp(listingTitle) })).toHaveCount(0);

	// The repairer view finds the person, and their page lists the listing.
	await go(page, `/reparateure?zeige=reparateure&q=${encodeURIComponent(run)}`);
	await page
		.getByTestId('repairer-results')
		.getByRole('link', { name: new RegExp(repairer.name) })
		.click();
	await expect(page.getByTestId('repairer-listings')).toContainText(listingTitle);
	await page
		.getByTestId('repairer-listings')
		.getByRole('link', { name: new RegExp(listingTitle) })
		.click();
	await expect(page).toHaveURL(new RegExp(`${listingUrl}$`));
	await expect(page.getByRole('heading', { name: listingTitle })).toBeVisible();
});

test('3 · the customer sends a direct request from the listing', async () => {
	const page = customerPage;
	await go(page, listingUrl);
	await page.getByRole('link', { name: 'Anfrage an diesen Reparateur senden' }).click();
	await expect(page).toHaveURL(/anfragen\/neu\?leistung=/);
	await page.waitForLoadState('networkidle');
	await expect(page.getByTestId('direct-notice')).toContainText(repairer.name);

	// Pre-filled from the listing: its category, and only its handover mode.
	const [listing] = await sql<{ category_id: string }[]>`
		select category_id from service_listing where title = ${listingTitle}`;
	await expect(page.locator('select[name="categoryId"]')).toHaveValue(listing.category_id);
	await expect(page.locator('input[name="handoverModes"]')).toHaveCount(1);
	await expect(page.locator('input[name="handoverModes"][value="dropoff"]')).toBeChecked();

	await page.locator('input[name="title"]').fill(requestTitle);
	await page
		.locator('textarea[name="description"]')
		.fill('Das Display hat einen Sprung quer über die ganze Breite, Touch geht noch.');
	await page.locator('input[type="file"]').setInputFiles(photoFixture);
	await expect(page.getByRole('button', { name: /Foto 1 entfernen/ })).toBeVisible();
	await page.locator('input[name="plz"]').fill('10115');
	await page.locator('input[name="city"]').fill('Berlin');
	await page.getByRole('button', { name: 'Anfrage senden' }).click();

	await expect(page).toHaveURL(/\/anfragen\/[0-9a-f-]{36}$/);
	await expect(page.getByTestId('direct-notice')).toContainText('Direktanfrage an');
	requestUrl = new URL(page.url()).pathname;

	const [row] = await sql<{ visibility: string; target: string }[]>`
		select visibility, target_repairer_id as target from repair_request where title = ${requestTitle}`;
	expect(row.visibility).toBe('direct');
	expect(row.target).toBe(await userId(repairer.email));
});

test('4 · other repairers and visitors neither find nor open the direct request', async () => {
	const page = otherPage;
	await signUp(page, other.name, other.email);
	await becomeRepairer(page, '10115');

	await go(page, `/anfragen?q=${encodeURIComponent(requestTitle)}&plz=`);
	await expect(page.getByRole('link', { name: requestTitle })).toHaveCount(0);
	const response = await page.goto(requestUrl);
	expect(response?.status()).toBe(404);

	await page.context().clearCookies();
	const anonymous = await page.goto(requestUrl);
	expect(anonymous?.status()).toBe(404);
});

test('5 · the target repairer is notified, sees it under Meine Leistungen and quotes', async () => {
	const page = repairerPage;
	await go(page, '/benachrichtigungen');
	await expect(page.getByText(`Direktanfrage: „${requestTitle}“`)).toBeVisible();

	await go(page, '/profil/meine-leistungen');
	const direct = page
		.getByTestId('direct-requests')
		.getByRole('link', { name: new RegExp(requestTitle) });
	await expect(direct).toContainText('Wartet auf dein Angebot');
	await direct.click();
	await expect(page).toHaveURL(new RegExp(`${requestUrl}$`));
	await expect(page.getByTestId('direct-notice')).toContainText('Direktanfrage an dich');

	const quote = page.locator('form[action="?/quote"]');
	await quote.locator('input[name="price"]').fill('59');
	await quote.locator('input[name="estimatedDays"]').fill('1');
	await quote.locator('input[name="handoverMode"][value="dropoff"]').check();
	await quote
		.locator('textarea[name="message"]')
		.fill('Ich habe das Display auf Lager, bring es gern morgen vorbei.');
	await quote.getByRole('button', { name: /Angebot (senden|abgeben|schicken)/ }).click();
	await expect(
		page.getByText(/Angebot (gesendet|abgegeben|verschickt)|Dein Angebot/)
	).toBeVisible();

	// From here on it's the normal flow: the customer sees the quote.
	await go(customerPage, requestUrl);
	await expect(customerPage.getByText('59,00 €').first()).toBeVisible();
});
