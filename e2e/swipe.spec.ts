// Swipe through requests (#62) and the Merkliste (#63): swiping on a phone, the keyboard on a
// desktop, then two quotes from the Merkliste at once, which the customer sees both of.
// Serial: each step builds on the one before. Runs on the desktop and the mobile project.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { email, go, signUp, sql, userId } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const isMobile = () => test.info().project.name === 'mobile';

let customer: { name: string; email: string };
let repairer: { name: string; email: string };
let customerPage: Page;
let repairerPage: Page;
/** A made-up word only these requests contain, so the swipe stack holds just them. */
let tag: string;
const requests: Record<'a' | 'b' | 'c', { id: string; title: string }> = {} as never;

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
	const run = Date.now().toString(36);
	tag = `Wischtest${run.replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)])}${info.project.name}`;
	customer = { name: 'E2E Swipe Kundin', email: email('swipe-kunde', info) };
	repairer = { name: 'E2E Swipe Reparateur', email: email('swipe-rep', info) };
	customerPage = await newPage(browser);
	repairerPage = await newPage(browser);
	await signUp(customerPage, customer.name, customer.email);
	await signUp(repairerPage, repairer.name, repairer.email);

	const customerId = await userId(customer.email);
	const [cat] = await sql<{ id: string }[]>`
		select id from category where parent_id is not null order by name limit 1`;
	// Newest first: a, then b, then c.
	for (const [key, item, ageMinutes] of [
		['a', 'Mixer', 1],
		['b', 'Radio', 2],
		['c', 'Lampe', 3]
	] as const) {
		const title = `E2E ${tag} ${item}`;
		const [row] = await sql<{ id: string }[]>`
			insert into repair_request (title, description, category_id, customer_id, plz, city,
				handover_modes, expires_at, created_at)
			values (${title}, 'E2E: Gerät geht nicht mehr an, bitte prüfen.', ${cat.id}, ${customerId},
				'10115', 'Berlin', '{shipping}', now() + interval '30 days',
				now() - make_interval(mins => ${ageMinutes}))
			returning id`;
		requests[key] = { id: row.id, title };
	}
});

test.afterAll(async () => {
	await customerPage?.context().close();
	await repairerPage?.context().close();
});

const card = (page: Page) => page.getByTestId('swipe-card');
const status = (page: Page) => page.getByTestId('swipe-status');
/** The Merkliste entry in the main nav, on every page, with its count of open saved requests. */
const navEntry = (page: Page) => page.getByTestId('nav-merkliste');
const navCount = (page: Page) => page.getByTestId('nav-merkliste-count');

/** Drags the card sideways by `dx` with the pointer, like a finger. */
async function drag(page: Page, dx: number) {
	// Grab the photo area, not under the sticky header.
	await page.evaluate(() => window.scrollTo(0, 0));
	const box = (await card(page).boundingBox())!;
	const x = box.x + box.width / 2;
	const y = box.y + box.height / 4;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + dx / 2, y, { steps: 5 });
	await page.mouse.move(x + dx, y, { steps: 5 });
	await page.mouse.up();
}

async function openStack(page: Page) {
	await go(page, `/anfragen/swipe?q=${tag}`);
	await expect(card(page).getByRole('heading')).toHaveText(requests.a.title);
}

test('1 · phone: swipe right saves, left hides, undo brings it back, tap opens', async () => {
	test.skip(!isMobile(), 'touch swiping on the phone project');
	const page = repairerPage;
	await openStack(page);
	// Nothing saved yet and no repairer profile: no Merkliste entry in the nav.
	await expect(navEntry(page)).toHaveCount(0);

	await drag(page, 200);
	await expect(status(page)).toHaveText(`„${requests.a.title}“ gemerkt.`);
	await expect(card(page).getByRole('heading')).toHaveText(requests.b.title);
	await expect(page.getByTestId('saved-count')).toHaveText('1');
	await expect(navCount(page)).toHaveText('1');
	await expect(navEntry(page)).toHaveAccessibleName('Merkliste, 1 gemerkte Anfrage');

	await drag(page, -200);
	await expect(status(page)).toHaveText(`„${requests.b.title}“ ausgeblendet.`);
	await expect(card(page).getByRole('heading')).toHaveText(requests.c.title);
	await page.getByRole('button', { name: 'Rückgängig' }).click();
	await expect(card(page).getByRole('heading')).toHaveText(requests.b.title);

	// A short drag snaps back and does nothing.
	await drag(page, 40);
	await expect(card(page).getByRole('heading')).toHaveText(requests.b.title);

	await drag(page, 200);
	await expect(status(page)).toHaveText(`„${requests.b.title}“ gemerkt.`);
	await expect(page.getByTestId('saved-count')).toHaveText('2');
	await expect(navEntry(page)).toHaveAccessibleName('Merkliste, 2 gemerkte Anfragen');

	// The phone menu lists it too, with the count as text.
	await page.getByRole('button', { name: 'Menü öffnen' }).click();
	const menuEntry = page.locator('#mobile-menu').getByRole('link', { name: /^Merkliste/ });
	await expect(menuEntry).toHaveAccessibleName(/^Merkliste\s*\(2 gemerkte Anfragen\)$/);
	await page.getByRole('button', { name: 'Menü schließen' }).click();

	// A tap on the photo opens the details.
	await card(page).click({ position: { x: 30, y: 30 } });
	await expect(page).toHaveURL(new RegExp(`/anfragen/${requests.c.id}$`));
});

test('1 · desktop: arrow keys, undo and the Merkliste panel', async () => {
	test.skip(isMobile(), 'keyboard on the desktop project');
	const page = repairerPage;
	await openStack(page);

	await page.keyboard.press('ArrowRight');
	await expect(status(page)).toHaveText(`„${requests.a.title}“ gemerkt.`);
	await page.keyboard.press('ArrowLeft');
	await expect(status(page)).toHaveText(`„${requests.b.title}“ ausgeblendet.`);
	await expect(card(page).getByRole('heading')).toHaveText(requests.c.title);
	await page.keyboard.press('z');
	await expect(card(page).getByRole('heading')).toHaveText(requests.b.title);
	await page.keyboard.press('ArrowRight');
	await expect(status(page)).toHaveText(`„${requests.b.title}“ gemerkt.`);
	await expect(navEntry(page)).toHaveAccessibleName('Merkliste, 2 gemerkte Anfragen');
	await expect(navCount(page)).toHaveText('2');

	// The buttons work too, with names that say what they do.
	await expect(
		page.getByRole('button', { name: `Merken: „${requests.c.title}“ auf die Merkliste` })
	).toBeVisible();

	// Merkliste panel: opens as a dialog, lists both, Escape closes it and gives focus back.
	const open = page.getByRole('button', { name: /^Merkliste \d+$/ });
	await open.click();
	const panel = page.getByRole('dialog', { name: /Merkliste/ });
	await expect(panel.getByRole('link', { name: requests.a.title })).toBeVisible();
	await expect(panel.getByRole('link', { name: requests.b.title })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(panel).toBeHidden();
	await expect(open).toBeFocused();

	await page.keyboard.press('ArrowUp');
	await expect(page).toHaveURL(new RegExp(`/anfragen/${requests.c.id}$`));
});

test('2 · nothing is hidden for good, the stored rows match', async () => {
	const repairerId = await userId(repairer.email);
	const saved = await sql<{ request_id: string }[]>`
		select request_id from saved_request where user_id = ${repairerId}`;
	expect(saved.map((r) => r.request_id).sort()).toEqual([requests.a.id, requests.b.id].sort());
	const [{ n }] = await sql<{ n: number }[]>`
		select count(*)::int as n from hidden_request where user_id = ${repairerId}`;
	expect(n).toBe(0);
});

test('3 · Merkliste: two quotes at once, then the customer sees both', async () => {
	const page = repairerPage;
	await go(page, '/anfragen/merkliste');
	await expect(page.getByTestId('saved-request')).toHaveCount(2);
	for (const [key, price] of [
		['a', '45'],
		['b', '60']
	] as const) {
		const id = requests[key].id;
		await page.locator(`input[name="price:${id}"]`).fill(price);
		await page.locator(`input[name="estimatedDays:${id}"]`).fill('3');
		await page
			.locator(`textarea[name="message:${id}"]`)
			.fill('Ich schaue mir das an und repariere es zügig.');
	}
	await page.getByRole('button', { name: 'Angebote senden' }).click();
	await expect(page.getByTestId('batch-summary')).toHaveText('2 Angebote gesendet');
	await expect(page.getByRole('heading', { name: 'Deine Merkliste ist leer' })).toBeVisible();
	// Sent ones leave the Merkliste: the entry stays (they quote now), just without a count.
	await expect(navEntry(page)).toHaveAccessibleName('Merkliste');
	await expect(navCount(page)).toHaveCount(0);

	for (const key of ['a', 'b'] as const) {
		await go(customerPage, `/anfragen/${requests[key].id}`);
		await expect(customerPage.getByRole('heading', { name: 'Angebote (1)' })).toBeVisible();
		await expect(customerPage.getByText(repairer.name).first()).toBeVisible();
	}

	// Quoted requests don't come back into the stack; only c is left.
	await go(page, `/anfragen/swipe?q=${tag}`);
	await expect(card(page).getByRole('heading')).toHaveText(requests.c.title);
	await page.keyboard.press('ArrowLeft');
	await expect(page.getByRole('heading', { name: 'Alles durchgeswipt' })).toBeVisible();
});
