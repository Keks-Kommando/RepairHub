// Flows 8–10 (#58): the login rate limit, password reset without email, data export and deleting
// the account.
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { PASSWORD } from './env.ts';
import { email, go, resetRateLimits, signUp, sql } from './helpers.ts';

test('8 · too many wrong passwords show the German rate-limit message', async ({ page }, info) => {
	const address = email('limit', info);
	await signUp(page, 'E2E Limit Lotte', address);
	await page.context().clearCookies();
	await resetRateLimits();

	await go(page, '/anmelden');
	const submit = async (password: string) => {
		await page.locator('input[name="email"]').fill(address);
		await page.locator('input[name="password"]').fill(password);
		// Wait for each answer: the error text from the try before is still on screen.
		await Promise.all([
			page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('/anmelden')),
			page.getByRole('button', { name: 'Anmelden', exact: true }).click()
		]);
	};
	// 5 failures are allowed per 15 minutes (#57) …
	for (let i = 0; i < 5; i++) {
		await submit('falsch-falsch');
		await expect(page.getByText('E-Mail oder Passwort ist falsch.')).toBeVisible();
	}
	// … the 6th try is refused, even with the right password.
	await submit(PASSWORD);
	await expect(
		page.getByText(/Zu viele Versuche – bitte in \d+ Minuten? erneut versuchen\./)
	).toBeVisible();
	await expect(page).toHaveURL(/anmelden/);
	await resetRateLimits();
});

test('9 · password reset without email set up points to the admin', async ({ page }) => {
	await go(page, '/anmelden');
	await page.getByRole('link', { name: 'Passwort vergessen?' }).click();
	await expect(page).toHaveURL(/passwort-vergessen/);
	await expect(page.getByText(/temporäres Passwort/)).toBeVisible();
	await expect(page.locator('input[name="email"]')).toHaveCount(0);
});

test('10 · data export download, then delete the account', async ({ page }, info) => {
	const address = email('loeschen', info);
	await signUp(page, 'E2E Delia Löscht', address);

	await go(page, '/profil/einstellungen');
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Daten herunterladen' }).click()
	]);
	expect(download.suggestedFilename()).toMatch(/^repairhub-daten-\d{4}-\d{2}-\d{2}\.json$/);
	const data = JSON.parse(await readFile(await download.path(), 'utf8'));
	expect(data.profil).toMatchObject({ name: 'E2E Delia Löscht', email: address });
	expect(Object.keys(data)).toEqual(
		expect.arrayContaining(['anfragen', 'auftraege', 'unterhaltungen', 'bewertungenErhalten'])
	);

	const form = page.locator('form[action="?/deleteAccount"]');
	const button = form.getByRole('button', { name: 'Konto endgültig löschen' });
	await form.locator('input[name="password"]').fill(PASSWORD);
	await form.locator('input[name="confirm"]').fill('löschen');
	await expect(button).toBeDisabled();
	await form.locator('input[name="confirm"]').fill('LÖSCHEN');
	await button.click();

	await expect(page).toHaveURL(/auf-wiedersehen/);
	await expect(page.getByRole('heading', { name: 'Dein Konto ist gelöscht' })).toBeVisible();
	const [row] = await sql<{ name: string; deleted: boolean }[]>`
		select name, deleted_at is not null as deleted from "user"
		where email like 'geloescht-%' order by deleted_at desc nulls last limit 1`;
	expect(row).toEqual({ name: 'Gelöschter Nutzer', deleted: true });

	// The old login is gone.
	await go(page, '/anmelden');
	await page.locator('input[name="email"]').fill(address);
	await page.locator('input[name="password"]').fill(PASSWORD);
	await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
	await expect(page.getByText('E-Mail oder Passwort ist falsch.')).toBeVisible();
});
