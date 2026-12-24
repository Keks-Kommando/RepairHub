// R6 accessibility audit (WCAG 2.2 AA): axe on the main pages, logged out and logged in as
// customer, repairer and admin, plus a few keyboard checks. Fails on serious or critical
// violations; moderate and minor ones are printed for the record. Runs on the desktop project.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SUPER_ADMIN } from './env.ts';
import { go, logIn, photoFixture, seedOrder, signUp, sql, userId } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const run = Date.now().toString(36);
const people = {
	customer: { name: 'E2E A11y Kundin', email: `e2e-a11y-kunde-${run}@example.invalid` },
	repairer: { name: 'E2E A11y Reparateur', email: `e2e-a11y-rep-${run}@example.invalid` }
};

const pages: Record<string, Page> = {};
const ids: Record<string, string> = {};

async function newPage(browser: Browser) {
	const context = await browser.newContext({ ...test.info().project.use });
	return context.newPage();
}

/** Runs axe on the current page. Serious/critical fail (soft, so one run lists every page). */
async function audit(page: Page, name: string) {
	// Scroll reveals start transparent; show them so contrast is measured on the real colours.
	await page.evaluate(() =>
		document.querySelectorAll('[data-reveal]').forEach((el) => el.setAttribute('data-reveal', 'in'))
	);
	await page.waitForTimeout(800);
	const result = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
		.analyze();
	const describe = (v: (typeof result.violations)[number]) =>
		`[${v.impact}] ${v.id}: ${v.help}\n${v.nodes
			.slice(0, 5)
			.map(
				(n) => `    ${n.target.join(' ')} — ${n.failureSummary?.split('\n').slice(1, 2).join('')}`
			)
			.join('\n')}`;
	const blocking = result.violations.filter(
		(v) => v.impact === 'serious' || v.impact === 'critical'
	);
	const other = result.violations.filter((v) => !blocking.includes(v));
	if (other.length) console.log(`a11y ${name} (not blocking):\n${other.map(describe).join('\n')}`);
	expect.soft(blocking.map(describe), `${name}: serious/critical axe violations`).toEqual([]);
}

async function check(
	who: string,
	path: string,
	name: string,
	after?: (page: Page) => Promise<void>
) {
	const page = pages[who];
	await go(page, path);
	if (after) await after(page);
	await audit(page, name);
}

test.beforeAll(async ({ browser }) => {
	test.setTimeout(240_000);
	for (const key of ['anon', 'customer', 'repairer', 'admin']) pages[key] = await newPage(browser);
	await signUp(pages.customer, people.customer.name, people.customer.email);
	await signUp(pages.repairer, people.repairer.name, people.repairer.email);
	const [existing] = await sql`select 1 from "user" where email = ${SUPER_ADMIN.email}`;
	if (existing) await logIn(pages.admin, SUPER_ADMIN.email);
	else await signUp(pages.admin, SUPER_ADMIN.name, SUPER_ADMIN.email);

	const { customer, repairer } = pages;
	await go(customer, '/profil');
	const profile = customer.locator('form[action="?/profile"]');
	await profile.locator('input[name="plz"]').fill('10115');
	await profile.locator('input[name="city"]').fill('Berlin');
	await profile.getByRole('button', { name: /Speichern/ }).click();
	await expect(profile.getByText(/Gespeichert/)).toBeVisible();

	await go(repairer, '/profil');
	const rep = repairer.locator('form[action="?/repairer"]');
	await rep.locator('input[name="enabled"]').check();
	await rep.locator('input[name="kind"][value="private"]').check();
	await rep.locator('textarea[name="description"]').fill('Elektronik und Haushaltsgeräte.');
	await rep.locator('input[name="categoryIds"]').first().check();
	await rep.locator('input[name="handoverModes"][value="shipping"]').check();
	await rep.getByRole('button', { name: /Speichern/ }).click();
	await expect(rep.getByText(/Gespeichert/)).toBeVisible();

	// A request with a photo (alt text), through the real form.
	await go(customer, '/anfragen/neu');
	await customer.locator('input[name="title"]').fill('E2E A11y Toaster wird nicht warm');
	await customer.locator('select[name="categoryId"]').selectOption({ index: 2 });
	await customer
		.locator('textarea[name="description"]')
		.fill('Der Toaster bleibt kalt, die Lampe leuchtet aber.');
	await customer.locator('input[type="file"]').setInputFiles([photoFixture]);
	await expect(customer.getByRole('button', { name: 'Foto 1 entfernen' })).toBeVisible();
	await customer.locator('input[name="handoverModes"][value="shipping"]').check();
	await customer
		.getByRole('button', { name: /Anfrage (veröffentlichen|erstellen|senden)/ })
		.click();
	await expect(customer).toHaveURL(/\/anfragen\/[0-9a-f-]{36}$/);
	ids.request = new URL(customer.url()).pathname.split('/').pop()!;

	await go(repairer, `/anfragen/${ids.request}`);
	const quote = repairer.locator('form[action="?/quote"]');
	await quote.locator('input[name="price"]').fill('49');
	await quote.locator('input[name="estimatedDays"]').fill('3');
	await quote.locator('input[name="handoverMode"][value="shipping"]').check();
	await quote.locator('textarea[name="message"]').fill('Heizdraht tauschen, ca. eine Stunde.');
	await quote.getByRole('button', { name: /Angebot (senden|abgeben|schicken)/ }).click();
	await expect(repairer.getByText(/Dein Angebot/).first()).toBeVisible();

	const [conversation] = await sql<{ id: string }[]>`
		select id from conversation where request_id = ${ids.request}
		and repairer_id = ${await userId(people.repairer.email)}`;
	ids.chat = conversation.id;
	await go(repairer, `/nachrichten/${ids.chat}`);
	await repairer.locator('input[type="file"]').setInputFiles([photoFixture]);
	await expect(repairer.locator('input[type="hidden"][name="images"]')).toHaveCount(1);
	await repairer.locator('textarea[name="body"]').fill('Hier ein Foto vom Ersatzteil.');
	await repairer.getByRole('button', { name: 'Senden' }).click();
	await expect(repairer.getByText('Hier ein Foto')).toBeVisible();

	for (const status of ['awaiting_payment', 'repaired', 'completed'] as const) {
		const { orderId } = await seedOrder(
			people.customer.email,
			people.repairer.email,
			status,
			`E2E A11y Auftrag (${status})`
		);
		ids[`order_${status}`] = orderId;
	}
	ids.customerId = await userId(people.customer.email);
	ids.repairerId = await userId(people.repairer.email);

	// One more request on the repairer's Merkliste (#63), so its quote form gets audited too.
	const [cat] = await sql<{ id: string }[]>`
		select id from category where parent_id is not null order by name limit 1`;
	const [saved] = await sql<{ id: string }[]>`
		insert into repair_request (title, description, category_id, customer_id, plz, city,
			handover_modes, expires_at)
		values ('E2E A11y Wasserkocher pfeift', 'E2E: Er pfeift beim Kochen sehr laut.', ${cat.id},
			${ids.customerId}, '10115', 'Berlin', '{shipping,dropoff}', now() + interval '30 days')
		returning id`;
	await sql`insert into saved_request (user_id, request_id) values (${ids.repairerId}, ${saved.id})`;

	// A service listing with a photo, through the real form (listings pages).
	await go(repairer, '/profil/meine-leistungen/neu');
	await repairer.waitForLoadState('networkidle');
	await repairer.locator('input[name="title"]').fill('E2E A11y Toaster-Reparatur');
	await repairer.locator('select[name="categoryId"]').selectOption({ index: 1 });
	await repairer
		.locator('textarea[name="description"]')
		.fill('Ich repariere Toaster und Wasserkocher, meist innerhalb einer Woche.');
	await repairer.locator('input[name="priceFrom"]').fill('29');
	await repairer.locator('input[name="handoverModes"][value="shipping"]').check();
	await repairer.locator('input[type="file"]').setInputFiles([photoFixture]);
	await expect(repairer.getByRole('button', { name: 'Foto 1 entfernen' })).toBeVisible();
	await repairer.getByRole('button', { name: 'Leistung speichern' }).click();
	await expect(repairer).toHaveURL(/meine-leistungen$/);
	const [listing] = await sql<{ id: string }[]>`
		select id from service_listing where repairer_id = ${ids.repairerId}`;
	ids.listing = listing.id;
});

test.afterAll(async () => {
	for (const page of Object.values(pages)) await page.context().close();
});

const routes: [string, () => string, string, ((page: Page) => Promise<void>)?][] = [
	['anon', () => '/', 'start'],
	['anon', () => '/anfragen', 'anfragen-gast'],
	['anon', () => '/anfragen?ansicht=karte', 'anfragen-karte'],
	['anon', () => `/anfragen/${ids.request}`, 'anfrage-gast'],
	['anon', () => '/anmelden', 'anmelden'],
	['anon', () => '/registrieren', 'registrieren'],
	['anon', () => '/passwort-vergessen', 'passwort-vergessen'],
	['anon', () => '/impressum', 'impressum'],
	['anon', () => '/datenschutz', 'datenschutz'],
	['anon', () => `/reparateure/${ids.repairerId}`, 'reparateur-gast'],
	['anon', () => '/reparateure', 'reparateure-leistungen'],
	['anon', () => '/reparateure?zeige=reparateure', 'reparateure-liste'],
	['anon', () => '/reparateure?plz=00000', 'reparateure-plz-fehler'],
	['anon', () => '/reparateure?q=gibt-es-nicht-xyz', 'reparateure-leer'],
	['anon', () => `/leistungen/${ids.listing}`, 'leistung-gast'],
	[
		'anon',
		() => '/anmelden',
		'anmelden-fehler',
		async (page) => {
			await page.locator('input[name="email"]').fill('niemand@example.invalid');
			await page.locator('input[name="password"]').fill('falsch-falsch');
			await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
			await expect(page.getByRole('alert').or(page.locator('[aria-live]')).first()).toBeVisible();
			for (const name of ['email', 'password']) {
				const field = page.locator(`input[name="${name}"]`);
				await expect(field).toHaveAttribute('aria-invalid', 'true');
				await expect(field).toHaveAttribute('aria-describedby', 'login-error');
			}
		}
	],
	['customer', () => '/anfragen', 'anfragen'],
	['customer', () => '/anfragen/neu', 'anfrage-neu'],
	[
		'customer',
		() => '/anfragen/neu',
		'anfrage-neu-fehler',
		async (page) => {
			await page.locator('input[name="title"]').fill('Kurz');
			await page
				.locator('form')
				.filter({ has: page.locator('input[name="title"]') })
				.evaluate((f: HTMLFormElement) => (f.noValidate = true));
			await page
				.getByRole('button', { name: /Anfrage (veröffentlichen|erstellen|senden)/ })
				.click();
			await page.waitForLoadState('networkidle');
		}
	],
	['customer', () => `/anfragen/${ids.request}`, 'anfrage-mit-angebot'],
	['customer', () => `/anfragen/${ids.request}/bearbeiten`, 'anfrage-bearbeiten'],
	['customer', () => '/profil', 'profil'],
	['customer', () => '/profil/einstellungen', 'einstellungen'],
	['customer', () => '/passwort-aendern', 'passwort-aendern'],
	['customer', () => '/willkommen', 'willkommen'],
	['customer', () => '/profil/meine-anfragen', 'meine-anfragen'],
	['customer', () => '/auftraege', 'auftraege'],
	['customer', () => `/auftraege/${ids.order_awaiting_payment}`, 'auftrag-bezahlen'],
	['customer', () => `/auftraege/${ids.order_repaired}`, 'auftrag-bestaetigen'],
	['customer', () => `/auftraege/${ids.order_completed}`, 'auftrag-bewerten'],
	['customer', () => '/nachrichten', 'nachrichten'],
	['customer', () => `/nachrichten/${ids.chat}`, 'chat'],
	['customer', () => '/benachrichtigungen', 'benachrichtigungen'],
	[
		'customer',
		() => `/reparateure/${ids.repairerId}`,
		'melden-dialog',
		async (page) => {
			await page.getByRole('button', { name: 'Melden', exact: true }).click();
			await expect(page.locator('dialog[open]')).toBeVisible();
		}
	],
	['repairer', () => `/anfragen/${ids.request}`, 'anfrage-als-reparateur'],
	['repairer', () => '/anfragen/swipe', 'swipe'],
	[
		'repairer',
		() => '/anfragen/swipe',
		'swipe-merkliste-offen',
		async (page) => {
			await page.getByRole('button', { name: /^Merkliste \d+$/ }).click();
			await expect(page.locator('dialog[open]')).toBeVisible();
		}
	],
	['repairer', () => '/anfragen/merkliste', 'merkliste'],
	['repairer', () => '/profil/meine-angebote', 'meine-angebote'],
	['repairer', () => '/profil/meine-leistungen', 'meine-leistungen'],
	['repairer', () => '/profil/meine-leistungen/neu', 'leistung-neu'],
	[
		'repairer',
		() => '/profil/meine-leistungen/neu',
		'leistung-neu-fehler',
		async (page) => {
			await page.waitForLoadState('networkidle');
			await page.locator('input[name="title"]').fill('Ab');
			await page
				.locator('form')
				.filter({ has: page.locator('input[name="title"]') })
				.evaluate((f: HTMLFormElement) => (f.noValidate = true));
			await page.getByRole('button', { name: 'Leistung speichern' }).click();
			await expect(page.getByRole('alert').first()).toBeVisible();
			// The field with the error is marked and points at its message.
			const title = page.locator('input[name="title"]');
			await expect(title).toHaveAttribute('aria-invalid', 'true');
			const described = await title.getAttribute('aria-describedby');
			await expect(page.locator(`[id="${described}"]`)).toHaveAttribute('role', 'alert');
		}
	],
	['repairer', () => `/profil/meine-leistungen/${ids.listing}`, 'leistung-bearbeiten'],
	['repairer', () => `/leistungen/${ids.listing}`, 'leistung-eigene'],
	['repairer', () => '/profil/auszahlungen', 'auszahlungen'],
	['repairer', () => `/auftraege/${ids.order_completed}`, 'auftrag-reparateur'],
	['repairer', () => `/nutzer/${ids.customerId}`, 'nutzer-profil'],
	['admin', () => '/admin', 'admin'],
	['admin', () => '/admin/nutzer', 'admin-nutzer'],
	['admin', () => `/admin/nutzer/${ids.customerId}`, 'admin-nutzer-detail'],
	['admin', () => '/admin/anfragen', 'admin-anfragen'],
	['admin', () => `/admin/anfragen/${ids.request}`, 'admin-anfrage-detail'],
	['admin', () => '/admin/auftraege', 'admin-auftraege'],
	['admin', () => `/admin/auftraege/${ids.order_completed}`, 'admin-auftrag-detail'],
	['admin', () => '/admin/meldungen', 'admin-meldungen'],
	['admin', () => '/admin/streitfaelle', 'admin-streitfaelle'],
	['admin', () => '/admin/kategorien', 'admin-kategorien'],
	['admin', () => '/admin/einrichtung', 'admin-einrichtung'],
	['admin', () => '/admin/protokoll', 'admin-protokoll'],
	['admin', () => '/admin/testdaten', 'admin-testdaten']
];

test('main pages have no serious or critical axe violations', async () => {
	test.setTimeout(600_000);
	for (const [who, path, name, after] of routes) {
		await test.step(name, () => check(who, path(), name, after));
	}
});

test('mobile menu: keyboard, Esc closes it and focus returns', async () => {
	const page = pages.customer;
	await page.setViewportSize({ width: 390, height: 844 });
	await go(page, '/profil');
	const button = page.getByRole('button', { name: 'Menü öffnen' });
	await button.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('#mobile-menu')).toBeVisible();
	await audit(page, 'menue-offen');
	await page.keyboard.press('Tab');
	await expect(page.locator('#mobile-menu a').first()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page.locator('#mobile-menu')).toBeHidden();
	await expect(page.getByRole('button', { name: 'Menü öffnen' })).toBeFocused();
	await page.setViewportSize({ width: 1280, height: 720 });
});

test('dialogs close with Esc and give focus back', async () => {
	const page = pages.customer;
	await go(page, `/reparateure/${ids.repairerId}`);
	const report = page.getByRole('button', { name: 'Melden', exact: true });
	await report.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('dialog[open]')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(report).toBeFocused();
	// "Abbrechen" by keyboard closes it too, without the same Enter reopening it.
	await page.keyboard.press('Enter');
	await page.locator('dialog[open]').getByRole('button', { name: 'Abbrechen' }).focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(report).toBeFocused();

	await go(page, `/nachrichten/${ids.chat}`);
	const image = page.getByRole('button', { name: /groß anzeigen/ }).first();
	await image.focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('dialog[open]')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(image).toBeFocused();
	await page.keyboard.press('Enter');
	await page.locator('dialog[open]').getByRole('button', { name: 'Schließen' }).focus();
	await page.keyboard.press('Enter');
	await expect(page.locator('dialog[open]')).toHaveCount(0);
	await expect(image).toBeFocused();
});

test('skip link jumps to the content', async () => {
	const page = pages.anon;
	await go(page, '/anfragen');
	await page.keyboard.press('Tab');
	const skip = page.getByRole('link', { name: 'Zum Inhalt springen' });
	await expect(skip).toBeFocused();
	await expect(skip).toBeVisible();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/#inhalt$/);
});

test('request photos have alt text', async () => {
	const page = pages.anon;
	await go(page, `/anfragen/${ids.request}`);
	const images = page.locator('main img');
	expect(await images.count()).toBeGreaterThan(0);
	for (const img of await images.all()) {
		expect((await img.getAttribute('alt'))?.trim(), 'photo alt').toBeTruthy();
	}
});

test('confirm popover: Esc and "Abbrechen" close it and focus returns to the trigger', async () => {
	const page = pages.admin;
	await go(page, `/admin/anfragen/${ids.request}`);
	const trigger = page.locator('summary', { hasText: 'Anfrage löschen' });
	await trigger.focus();
	await page.keyboard.press('Enter');
	const popover = page.getByRole('alertdialog', { name: 'Anfrage löschen' });
	await expect(popover).toBeVisible();
	await page.keyboard.press('Tab');
	await expect(popover.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(popover).toBeHidden();
	await expect(trigger).toBeFocused();
	await page.keyboard.press('Enter');
	await popover.getByRole('button', { name: 'Abbrechen' }).focus();
	await page.keyboard.press('Enter');
	await expect(popover).toBeHidden();
	await expect(trigger).toBeFocused();
});
