// Demo data (#61): the super admin creates it under Admin → Testdaten, the marketplace pages show
// it (browse, map, a request with photos, a repairer page with listings and reviews), and the
// wipe removes it again, photos included. Ends with the data gone, so later specs see none of it.
import { expect, test, type Page } from '@playwright/test';
import { SUPER_ADMIN } from './env.ts';
import { go, logIn, signUp, sql, storedFiles } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

let admin: Page;

test.beforeAll(async ({ browser }) => {
	admin = await browser.newPage();
	const [existing] = await sql`select 1 from "user" where email = ${SUPER_ADMIN.email}`;
	if (existing) await logIn(admin, SUPER_ADMIN.email);
	else await signUp(admin, SUPER_ADMIN.name, SUPER_ADMIN.email);
});

test.afterAll(async () => {
	// Leave nothing behind, even if a test failed half-way.
	if (admin) {
		await go(admin, '/admin/testdaten');
		if (await admin.getByText('Demo-Daten löschen').first().isVisible()) await wipeDemo(admin);
		await admin.close();
	}
});

async function createDemo(page: Page) {
	await go(page, '/admin/testdaten');
	await page.getByRole('button', { name: /^(Anlegen|Neu anlegen)$/ }).click();
	await expect(page.getByText(/Demo-Daten angelegt: 14 Konten, 23 Anfragen/)).toBeVisible({
		timeout: 60_000
	});
}

/** The two-step ConfirmButton: open it, then confirm in its dialog. */
async function wipeDemo(page: Page) {
	await page.locator('summary', { hasText: 'Demo-Daten löschen' }).click();
	await page
		.getByRole('alertdialog', { name: 'Demo-Daten löschen' })
		.getByRole('button', { name: 'Demo-Daten löschen' })
		.click();
	await expect(page.getByText(/Demo-Daten gelöscht/)).toBeVisible();
}

const demoFiles = async () => (await storedFiles()).filter((f) => /\/demo-[a-z-]+\//.test(f));

test('creating the demo data twice leaves one set', async () => {
	await createDemo(admin);
	await createDemo(admin);
	const [{ n }] = await sql`select count(*)::int as n from "user" where id like 'demo-%'`;
	expect(n).toBe(14);
	const [{ requests }] =
		await sql`select count(*)::int as requests from repair_request where is_test and customer_id like 'demo-%'`;
	expect(requests).toBe(23);
	// Only the second run's photos are left in storage, each with its thumbnail.
	const [{ photos }] = await sql`select
		(select count(*) from request_image ri join repair_request r on r.id = ri.request_id
			where r.customer_id like 'demo-%')
		+ (select count(*) from listing_image li join service_listing l on l.id = li.listing_id
			where l.repairer_id like 'demo-%') as photos`;
	const files = await demoFiles();
	expect(files.filter((f) => !f.endsWith('_thumb.webp'))).toHaveLength(Number(photos));
	expect(files.filter((f) => f.endsWith('_thumb.webp'))).toHaveLength(Number(photos));
});

test('the marketplace shows the demo data', async ({ page }) => {
	// Browse: the list, then the map.
	await go(page, '/anfragen');
	await expect(page.getByText('iPhone 12: Display gesprungen')).toBeVisible();
	await expect(page.getByText('Bergschuhe: Sohle löst sich vorne')).toBeVisible();
	await go(page, '/anfragen?ansicht=karte');
	await expect(page.locator('.leaflet-marker-icon').first()).toBeVisible();

	// A request with photos and quotes.
	await go(page, '/anfragen');
	await page.getByText('iPhone 12: Display gesprungen').click();
	await expect(page.getByRole('heading', { name: 'iPhone 12: Display gesprungen' })).toBeVisible();
	const main = page.getByAltText(/^Foto 1 von iPhone 12/);
	await expect(main).toHaveAttribute('src', /\/demo-lena-hofmann\//);
	await expect.poll(() => main.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(800);
	// The photo strip below loads the 384 px thumbnails.
	const strip = page.locator('main button img[src*="/demo-lena-hofmann/"]');
	await expect(strip.first()).toHaveAttribute('src', /_thumb\.webp$/);

	// A repairer page with listings and reviews.
	await go(page, '/reparateure/demo-radwerk-siegsdorf');
	await expect(page.getByText('Radwerk Siegsdorf').first()).toBeVisible();
	await expect(page.getByText('Fahrrad-Inspektion komplett')).toBeVisible();
	await expect(page.getByText(/Bewertungen als Reparateur \(1\)/)).toBeVisible();
	await expect(page.getByText(/Bremsen sind wie neu/)).toBeVisible();

	// Finding repairers lists the demo listings.
	await go(page, '/reparateure');
	await expect(page.getByText('Displaytausch für iPhone und Samsung')).toBeVisible();
});

test('the wipe removes the demo data and its photos, nothing else', async () => {
	const [{ others }] =
		await sql`select count(*)::int as others from "user" where id not like 'demo-%'`;
	await go(admin, '/admin/testdaten');
	await wipeDemo(admin);
	await expect(admin.getByText('Demo-Daten gelöscht (14 Konten).')).toBeVisible();

	const [{ n }] = await sql`select count(*)::int as n from "user" where id like 'demo-%'`;
	expect(n).toBe(0);
	const [{ left }] = await sql`select count(*)::int as left from "user" where id not like 'demo-%'`;
	expect(left).toBe(others);
	expect(await demoFiles()).toHaveLength(0);
});
