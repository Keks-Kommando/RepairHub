// #59 mobile layout guard: every logged-in page, seeded with realistic (and deliberately long)
// German content, must not scroll sideways on a phone. Runs on the mobile project.
//
// SCREENS=<dir> also saves full-page screenshots at 375, 390 and 768 px wide and writes
// <dir>/report.json with small touch targets, for reviewing the design by eye.
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { SUPER_ADMIN } from './env.ts';
import { go, logIn, photoFixture, seedOrder, signUp, sql, userId } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const SCREENS = process.env.SCREENS;
const PHONES = [
	{ width: 375, height: 812 },
	{ width: 390, height: 844 }
];
const TABLET = { width: 768, height: 1024 };

// Long on purpose: German compounds, a long email and an unbroken URL are what breaks layouts.
const LONG_WORD = 'Kaffeevollautomatenbrüheinheitsdichtungsaustausch';
const run = Date.now().toString(36);
const people = {
	customer: {
		name: 'Hildegard Schnarrenberger-Wolkenstein',
		email: `e2e-hildegard.schnarrenberger-wolkenstein.${run}@kundendienst-beispiel.example.invalid`
	},
	repairer: {
		name: 'Reparaturwerkstatt Donaudampfschifffahrt',
		email: `e2e-layout-rep-${run}@example.invalid`
	},
	repairer2: { name: 'E2E Zweite Reparateurin', email: `e2e-layout-rep2-${run}@example.invalid` },
	newbie: { name: 'E2E Neu', email: `e2e-layout-neu-${run}@example.invalid` }
};

const pages: Record<string, Page> = {};
const ids: Record<string, string> = {};
const report: Record<string, unknown> = {};

async function newPage(browser: Browser) {
	const context = await browser.newContext({ ...test.info().project.use, viewport: PHONES[0] });
	return context.newPage();
}

async function fillAddress(page: Page, street: string, plz: string) {
	await go(page, '/profil#adresse');
	const form = page.locator('form#adresse');
	await form.locator('input[name="street"]').fill(street);
	await form.locator('input[name="houseNumber"]').fill('112b');
	await form.locator('input[name="plz"]').fill(plz);
	await form.locator('input[name="city"]').fill('Berlin');
	await form.getByRole('button', { name: /Speichern/ }).click();
	await expect(form.getByText(/Gespeichert/)).toBeVisible();
}

async function createRequest(page: Page, title: string, withPhoto: boolean) {
	await go(page, '/anfragen/neu');
	await page.locator('input[name="title"]').fill(title);
	await page.locator('select[name="categoryId"]').selectOption({ index: 2 });
	await page
		.locator('textarea[name="description"]')
		.fill(
			`Seit dem ${LONG_WORD} tropft es. Anleitung, die ich befolgt habe: https://www.beispiel-hersteller.example/service/anleitungen/kaffeevollautomat-modell-xs-2000-entkalken-und-dichtung-wechseln.pdf\n\nBitte vorher melden.`
		);
	// A photo is required; the first request gets two to show the gallery.
	const photos = withPhoto ? [photoFixture, photoFixture] : [photoFixture];
	await page.locator('input[type="file"]').setInputFiles(photos);
	await expect(page.getByRole('button', { name: `Foto ${photos.length} entfernen` })).toBeVisible();
	await page.locator('input[name="handoverModes"][value="shipping"]').check();
	await page.locator('input[name="budget"]').fill('120');
	await page.getByRole('button', { name: /Anfrage (veröffentlichen|erstellen|senden)/ }).click();
	await expect(page).toHaveURL(/\/anfragen\/[0-9a-f-]{36}$/);
	return new URL(page.url()).pathname.split('/').pop()!;
}

async function quote(page: Page, requestId: string, price: string, message: string) {
	await go(page, `/anfragen/${requestId}`);
	const form = page.locator('form[action="?/quote"]');
	await form.locator('input[name="price"]').fill(price);
	await form.locator('input[name="estimatedDays"]').fill('5');
	await form.locator('input[name="handoverMode"][value="shipping"]').check();
	await form.locator('textarea[name="message"]').fill(message);
	await form.getByRole('button', { name: /Angebot (senden|abgeben|schicken)/ }).click();
	await expect(page.getByText(/Dein Angebot/).first()).toBeVisible();
}

async function enableRepairer(page: Page, business: boolean) {
	await go(page, '/profil');
	const form = page.locator('form[action="?/repairer"]');
	await form.locator('input[name="enabled"]').check();
	await form.locator(`input[name="kind"][value="${business ? 'business' : 'private'}"]`).check();
	if (business) {
		await form
			.locator('input[name="companyName"]')
			.fill('Elektro- und Haushaltsgerätereparaturwerkstatt Schnarrenberger GmbH & Co. KG');
	}
	await form
		.locator('textarea[name="description"]')
		.fill(`Spezialisiert auf ${LONG_WORD} und Elektronik. Seit 1998 im Kiez.`);
	await form.locator('input[name="categoryIds"]').first().check();
	await form.locator('input[name="handoverModes"][value="shipping"]').check();
	await form.getByRole('button', { name: /Speichern/ }).click();
	await expect(form.getByText(/Gespeichert/)).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
	test.setTimeout(240_000);
	for (const key of ['customer', 'repairer', 'repairer2', 'newbie', 'admin']) {
		pages[key] = await newPage(browser);
	}
	for (const key of ['customer', 'repairer', 'repairer2', 'newbie'] as const) {
		await signUp(pages[key], people[key].name, people[key].email);
	}
	const [existing] = await sql`select 1 from "user" where email = ${SUPER_ADMIN.email}`;
	if (existing) await logIn(pages.admin, SUPER_ADMIN.email);
	else await signUp(pages.admin, SUPER_ADMIN.name, SUPER_ADMIN.email);

	const { customer, repairer, repairer2 } = pages;
	await go(customer, '/profil');
	const profile = customer.locator('form[action="?/profile"]');
	await profile.locator('input[name="plz"]').fill('10115');
	await profile.locator('input[name="city"]').fill('Berlin');
	await profile.locator('textarea[name="bio"]').fill(`Ich mag ${LONG_WORD}.`);
	await profile.getByRole('button', { name: /Speichern/ }).click();
	await expect(profile.getByText(/Gespeichert/)).toBeVisible();
	await fillAddress(customer, 'Bürgermeister-Schnarrenberger-Straße', '10115');

	await enableRepairer(repairer, true);
	await fillAddress(repairer, 'Werkstatthinterhofgasse', '10117');
	await enableRepairer(repairer2, false);

	ids.request = await createRequest(customer, `${LONG_WORD} beim Kaffeevollautomaten`, true);
	ids.openRequest = await createRequest(customer, 'Toaster wird nicht mehr warm', false);
	await quote(repairer, ids.request, '89', `Ich tausche die Dichtung, ${LONG_WORD} inklusive.`);
	await quote(repairer2, ids.request, '64,50', 'Kann ich nächste Woche machen.');

	// Chat with two images from the repairer and a long URL from the customer.
	await go(repairer, `/anfragen/${ids.request}`);
	const [conversation] = await sql<{ id: string }[]>`
		select c.id from conversation c where c.request_id = ${ids.request}
		and c.repairer_id = ${await userId(people.repairer.email)}`;
	ids.chat = conversation.id;
	await go(repairer, `/nachrichten/${ids.chat}`);
	await repairer.locator('input[type="file"]').setInputFiles([photoFixture, photoFixture]);
	await expect(repairer.locator('input[type="hidden"][name="images"]')).toHaveCount(2);
	await repairer
		.locator('textarea[name="body"]')
		.fill('Hier zwei Fotos von der Dichtung, die ich verbauen würde.');
	await repairer.getByRole('button', { name: 'Senden' }).click();
	await expect(repairer.getByText('Hier zwei Fotos')).toBeVisible();
	await go(customer, `/nachrichten/${ids.chat}`);
	await customer
		.locator('textarea[name="body"]')
		.fill(
			'Danke! Ist es diese hier? https://www.beispiel-ersatzteilhandel.example/produkte/dichtungen/kaffeevollautomat/xs-2000/original-ersatzteil-brueheinheit-dichtungssatz-komplett'
		);
	await customer.getByRole('button', { name: 'Senden' }).click();
	await expect(customer.getByText(/Ist es diese hier/)).toBeVisible();

	// Orders in every status (the way there is covered by marketplace.spec.ts).
	const statuses = [
		'awaiting_payment',
		'paid',
		'in_progress',
		'repaired',
		'completed',
		'cancelled',
		'disputed',
		'refunded'
	] as const;
	for (const status of statuses) {
		const { orderId } = await seedOrder(
			people.customer.email,
			people.repairer.email,
			status,
			`${LONG_WORD} (${status})`
		);
		ids[`order_${status}`] = orderId;
	}
	const customerId = await userId(people.customer.email);
	const repairerId = await userId(people.repairer.email);
	for (const status of ['disputed', 'refunded'] as const) {
		const resolved = status === 'refunded';
		const [d] = await sql<{ id: string }[]>`
			insert into dispute (order_id, opened_by, reason, details, status, previous_status,
				decision, decision_note, refund_cents, decided_at)
			values (${ids[`order_${status}`]}, ${customerId}, 'not_repaired',
				${`Nach der Reparatur tropft es weiter. ${LONG_WORD} hat nichts gebracht.`},
				${resolved ? 'resolved' : 'open'}, 'repaired', ${resolved ? 'full_refund' : null},
				${resolved ? 'Laut Fotos nicht repariert, daher volle Erstattung.' : null},
				${resolved ? 8000 : null}, ${resolved ? sql`now()` : null})
			returning id`;
		ids[`dispute_${status}`] = d.id;
	}
	await sql`
		insert into review (order_id, author_id, subject_id, direction, rating, text, published_at)
		values (${ids.order_completed}, ${customerId}, ${repairerId}, 'customer_to_repairer', 5,
			${`Super schnell, ${LONG_WORD} erledigt.`}, now())`;
	const [message] = await sql<{ id: string }[]>`
		select id from message where conversation_id = ${ids.chat} order by created_at limit 1`;
	await sql`
		insert into report (reporter_id, target_type, target_id, reason, details)
		values (${customerId}, 'user', ${repairerId}, 'contact',
			${`Will per ${people.customer.email} außerhalb bezahlt werden.`}),
			(${customerId}, 'message', ${message.id}, 'spam', null)`;
	await sql`
		insert into admin_log (actor_id, action, target, details)
		values (${await userId(SUPER_ADMIN.email)}, 'user.update', ${people.customer.email},
			${sql.json({ name: people.customer.name, grund: LONG_WORD })})`;
});

test.afterAll(async () => {
	for (const page of Object.values(pages)) await page.context().close();
	if (SCREENS) writeFileSync(`${SCREENS}/report.json`, JSON.stringify(report, null, 2));
});

/** Width overflow plus the elements sticking out, for a readable failure. */
async function overflow(page: Page) {
	return page.evaluate(() => {
		const width = document.documentElement.clientWidth;
		const scroll = document.documentElement.scrollWidth;
		const out: string[] = [];
		if (scroll > width) {
			for (const el of document.querySelectorAll<HTMLElement>('body *')) {
				const r = el.getBoundingClientRect();
				if (getComputedStyle(el).visibility === 'hidden') continue;
				// Report the outermost element sticking out, not every descendant of it.
				if (el.parentElement && el.parentElement.getBoundingClientRect().right > width + 1)
					continue;
				if (r.width > 0 && r.right > width + 1) {
					const cls = typeof el.className === 'string' ? el.className.slice(0, 60) : '';
					out.push(
						`${el.tagName.toLowerCase()}.${cls} → ${Math.round(r.right)}px "${(el.innerText ?? '').slice(0, 40)}"`
					);
				}
			}
		}
		return { width, scroll, out: out.slice(0, 6) };
	});
}

/** Visible controls smaller than 44 × 44 px (links inside running text excluded). */
async function smallTargets(page: Page) {
	return page.evaluate(() => {
		const found: string[] = [];
		for (const el of document.querySelectorAll<HTMLElement>(
			'a, button, summary, input:not([type="hidden"]), select, [role="button"]'
		)) {
			const r = el.getBoundingClientRect();
			if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
			if (el.tagName === 'A' && el.closest('p, li > span, dd')) continue;
			if (el.matches('input[type="checkbox"], input[type="radio"]') && el.closest('label')) {
				const l = el.closest('label')!.getBoundingClientRect();
				if (l.height >= 44) continue;
			}
			if (r.height < 44 || r.width < 44) {
				const label = (
					el.getAttribute('aria-label') ??
					el.innerText ??
					el.getAttribute('name') ??
					''
				).trim();
				found.push(
					`${el.tagName.toLowerCase()} ${Math.round(r.width)}×${Math.round(r.height)} "${label.slice(0, 30)}"`
				);
			}
		}
		return [...new Set(found)];
	});
}

async function check(
	who: string,
	path: string,
	name: string,
	after?: (page: Page) => Promise<void>
) {
	const page = pages[who];
	const sizes = SCREENS ? [...PHONES, TABLET] : PHONES;
	for (const size of sizes) {
		await page.setViewportSize(size);
		await go(page, path);
		if (after) await after(page);
		const result = await overflow(page);
		expect
			.soft(result.scroll, `${name} at ${size.width}px scrolls sideways:\n${result.out.join('\n')}`)
			.toBeLessThanOrEqual(result.width);
		if (SCREENS) {
			mkdirSync(SCREENS, { recursive: true });
			await page.screenshot({ path: `${SCREENS}/${size.width}-${name}.png`, fullPage: true });
			if (size.width === 375) report[name] = await smallTargets(page);
		}
	}
}

const routes: [string, () => string, string, ((page: Page) => Promise<void>)?][] = [
	['customer', () => '/profil', 'profil'],
	['customer', () => '/profil/einstellungen', 'einstellungen'],
	['repairer', () => '/profil/auszahlungen', 'auszahlungen'],
	['customer', () => '/profil/meine-anfragen', 'meine-anfragen'],
	['repairer', () => '/profil/meine-angebote', 'meine-angebote'],
	['newbie', () => '/willkommen', 'willkommen'],
	['newbie', () => '/profil/meine-anfragen', 'meine-anfragen-leer'],
	['newbie', () => '/auftraege', 'auftraege-leer'],
	['newbie', () => '/nachrichten', 'nachrichten-leer'],
	['newbie', () => '/benachrichtigungen', 'benachrichtigungen-leer'],
	['customer', () => '/anfragen/neu', 'anfrage-neu'],
	['customer', () => `/anfragen/${ids.openRequest}/bearbeiten`, 'anfrage-bearbeiten'],
	['customer', () => `/anfragen/${ids.request}`, 'anfrage-angebote'],
	['repairer', () => `/anfragen/${ids.request}`, 'anfrage-als-reparateur'],
	['repairer2', () => `/anfragen/${ids.openRequest}`, 'anfrage-angebot-abgeben'],
	['customer', () => '/anfragen', 'anfragen'],
	['customer', () => '/auftraege', 'auftraege'],
	...[
		'awaiting_payment',
		'paid',
		'in_progress',
		'repaired',
		'completed',
		'cancelled',
		'disputed',
		'refunded'
	].flatMap(
		(s) =>
			[
				['customer', () => `/auftraege/${ids[`order_${s}`]}`, `auftrag-${s}-kunde`],
				['repairer', () => `/auftraege/${ids[`order_${s}`]}`, `auftrag-${s}-reparateur`]
			] as [string, () => string, string][]
	),
	['customer', () => '/nachrichten', 'nachrichten'],
	['customer', () => `/nachrichten/${ids.chat}`, 'chat'],
	[
		'customer',
		() => `/nachrichten/${ids.chat}`,
		'chat-lightbox',
		async (page) => {
			await page.getByRole('button', { name: /Bild 1 von 2 groß anzeigen/ }).click();
			await expect(page.locator('dialog[open]')).toBeVisible();
		}
	],
	['repairer', () => '/benachrichtigungen', 'benachrichtigungen'],
	[
		'customer',
		() => `/reparateure/${ids.repairerId}`,
		'reparateur-profil',
		async (page) => {
			await page.getByRole('button', { name: 'Melden', exact: true }).click();
			await expect(page.locator('dialog[open]')).toBeVisible();
		}
	],
	['repairer', () => `/nutzer/${ids.customerId}`, 'nutzer-profil'],
	[
		'customer',
		() => '/profil',
		'menue-offen',
		async (page) => {
			const menu = page.getByRole('button', { name: /Menü/ });
			if (await menu.isVisible()) {
				await menu.click();
				await expect(page.locator('#mobile-menu')).toBeVisible();
				await page.waitForTimeout(600); // let the slide-in finish before the screenshot
			}
		}
	],
	['admin', () => '/admin', 'admin'],
	['admin', () => '/admin/nutzer', 'admin-nutzer'],
	['admin', () => `/admin/nutzer/${ids.customerId}`, 'admin-nutzer-detail'],
	['admin', () => '/admin/anfragen', 'admin-anfragen'],
	['admin', () => `/admin/anfragen/${ids.request}`, 'admin-anfrage-detail'],
	['admin', () => '/admin/auftraege', 'admin-auftraege'],
	['admin', () => `/admin/auftraege/${ids.order_disputed}`, 'admin-auftrag-detail'],
	['admin', () => '/admin/meldungen', 'admin-meldungen'],
	['admin', () => '/admin/streitfaelle', 'admin-streitfaelle'],
	['admin', () => `/admin/streitfaelle/${ids.dispute_disputed}`, 'admin-streitfall-offen'],
	['admin', () => `/admin/streitfaelle/${ids.dispute_refunded}`, 'admin-streitfall-entschieden'],
	['admin', () => '/admin/einrichtung', 'admin-einrichtung'],
	['admin', () => '/admin/protokoll', 'admin-protokoll'],
	['admin', () => '/admin/kategorien', 'admin-kategorien'],
	['admin', () => '/admin/testdaten', 'admin-testdaten']
];

test('logged-in pages do not scroll sideways on a phone', async () => {
	test.setTimeout(600_000);
	ids.customerId = await userId(people.customer.email);
	ids.repairerId = await userId(people.repairer.email);
	for (const [who, path, name, after] of routes) {
		await test.step(name, () => check(who, path(), name, after));
	}
});

// #56 legal pages: public, so checked logged out, on phones and on a desktop width. Each one
// carries the draft note and is linked from the footer.
const LEGAL = [
	['/agb', 'Allgemeine Geschäftsbedingungen'],
	['/datenschutz', 'Datenschutzerklärung'],
	['/cookies', 'Cookie-Hinweis'],
	['/impressum', 'Impressum']
] as const;

test('legal pages render on phone and desktop without sideways scroll', async ({ browser }) => {
	const context = await browser.newContext({ ...test.info().project.use, viewport: PHONES[0] });
	const page = await context.newPage();
	for (const [path, title] of LEGAL) {
		await test.step(path, async () => {
			for (const size of [...PHONES, { width: 1280, height: 800 }]) {
				await page.setViewportSize(size);
				await go(page, path);
				await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
				await expect(page.getByRole('complementary', { name: 'Hinweis' })).toContainText(
					'Schulprojekt'
				);
				const footer = page.getByRole('navigation', { name: 'Rechtliches' });
				for (const [href] of LEGAL) await expect(footer.locator(`a[href="${href}"]`)).toBeVisible();
				const result = await overflow(page);
				expect
					.soft(
						result.scroll,
						`${path} at ${size.width}px scrolls sideways:\n${result.out.join('\n')}`
					)
					.toBeLessThanOrEqual(result.width);
				if (SCREENS) {
					mkdirSync(SCREENS, { recursive: true });
					await page.screenshot({
						path: `${SCREENS}/${size.width}-legal${path.replace('/', '-')}.png`,
						fullPage: true
					});
				}
			}
		});
	}
	// Sign-up names AGB and Datenschutz right above the form's end.
	await go(page, '/registrieren');
	const consent = page.locator('p', { hasText: 'Mit der Registrierung akzeptierst du' });
	await expect(consent.locator('a[href="/agb"]')).toBeVisible();
	await expect(consent.locator('a[href="/datenschutz"]')).toBeVisible();
	await context.close();
});
