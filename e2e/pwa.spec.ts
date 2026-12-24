// #60 PWA: the web app manifest is linked, valid and installable, and every icon it names exists.
import { expect, test } from '@playwright/test';

test('manifest is linked, valid and points at real icons', async ({ page, request }) => {
	await page.goto('/');
	// SvelteKit writes asset links relative to the page (./manifest.webmanifest).
	const abs = async (selector: string) =>
		new URL((await page.locator(selector).getAttribute('href'))!, page.url()).pathname;
	const href = await abs('link[rel="manifest"]');
	expect(href).toBe('/manifest.webmanifest');
	await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#181818');
	expect(await abs('link[rel="apple-touch-icon"]')).toBe('/apple-touch-icon.png');

	const response = await request.get(href);
	expect(response.ok()).toBe(true);
	const manifest = await response.json();
	expect(manifest).toMatchObject({
		name: 'RepairHub',
		short_name: 'RepairHub',
		lang: 'de',
		start_url: '/',
		scope: '/',
		display: 'standalone',
		theme_color: expect.stringMatching(/^#[0-9a-f]{6}$/i),
		background_color: expect.stringMatching(/^#[0-9a-f]{6}$/i)
	});

	// Chrome's install criteria: a 192px and a 512px icon; Android also wants a maskable one.
	const icons: { src: string; sizes: string; type: string; purpose?: string }[] = manifest.icons;
	const has = (sizes: string, purpose: string) =>
		icons.some((i) => i.sizes === sizes && (i.purpose ?? 'any').split(' ').includes(purpose));
	expect(has('192x192', 'any')).toBe(true);
	expect(has('512x512', 'any')).toBe(true);
	expect(has('512x512', 'maskable')).toBe(true);

	for (const src of [...icons.map((i) => i.src), '/apple-touch-icon.png', '/offline.html']) {
		const file = await request.get(src);
		expect(file.ok(), src).toBe(true);
	}
	for (const icon of icons) {
		const file = await request.get(icon.src);
		expect(file.headers()['content-type'], icon.src).toContain(icon.type);
		// PNG header: width and height are big-endian at bytes 16 and 20.
		const png = await file.body();
		const [w, h] = icon.sizes.split('x').map(Number);
		expect([png.readUInt32BE(16), png.readUInt32BE(20)], icon.src).toEqual([w, h]);
	}
});
