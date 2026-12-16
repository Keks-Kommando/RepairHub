import { describe, expect, it } from 'vitest';
import {
	escapeHtml,
	isUndeliverableAddress,
	renderEmail,
	safeUrl,
	UNSUBSCRIBE_PATH
} from './email.ts';

const origin = 'https://repairhub.example';

describe('renderEmail', () => {
	const base = {
		subject: 'Neues Angebot für „Kaffeemaschine“',
		heading: 'Neues Angebot',
		paragraphs: ['Hallo Anna,', 'Zeile eins\nZeile zwei'],
		button: { label: 'Ansehen', url: '/anfragen/123' },
		footer: 'notification' as const
	};

	it('makes HTML and text with an absolute button link', () => {
		const mail = renderEmail(base, origin);
		expect(mail.subject).toBe(base.subject);
		expect(mail.html).toContain('href="https://repairhub.example/anfragen/123"');
		expect(mail.html).toContain('Zeile eins<br>Zeile zwei');
		expect(mail.text).toContain('Ansehen: https://repairhub.example/anfragen/123');
		expect(mail.html).toContain('lang="de"');
	});

	it('links to the settings for unsubscribing, only in notifications', () => {
		const unsubscribe = new URL(UNSUBSCRIBE_PATH, origin).href;
		expect(renderEmail(base, origin).html).toContain(escapeHtml(unsubscribe));
		expect(renderEmail(base, origin).text).toContain(unsubscribe);
		const account = renderEmail({ ...base, footer: 'account' }, origin);
		expect(account.html).not.toContain('abbestellen');
		expect(account.text).not.toContain(unsubscribe);
	});

	it('escapes user text, so names and messages cannot inject HTML', () => {
		const mail = renderEmail(
			{ ...base, heading: '<script>alert(1)</script>', paragraphs: ['Tom & "Jerry"'] },
			origin
		);
		expect(mail.html).not.toContain('<script>');
		expect(mail.html).toContain('&lt;script&gt;');
		expect(mail.html).toContain('Tom &amp; &quot;Jerry&quot;');
		// The text version stays plain.
		expect(mail.text).toContain('Tom & "Jerry"');
	});

	it('never puts a javascript: link into a button', () => {
		const mail = renderEmail(
			{ ...base, button: { label: 'x', url: 'javascript:alert(1)' } },
			origin
		);
		expect(mail.html).not.toContain('javascript:');
	});
});

describe('safeUrl', () => {
	it('resolves paths against the origin and keeps http(s) links', () => {
		expect(safeUrl('/a?b=1', origin)).toBe('https://repairhub.example/a?b=1');
		expect(safeUrl('https://other.example/x', origin)).toBe('https://other.example/x');
		expect(safeUrl('data:text/html,hi', origin)).toBe(origin);
	});
});

describe('isUndeliverableAddress', () => {
	it('catches reserved test domains', () => {
		for (const email of [
			'test-rep-a@example.invalid',
			'a@foo.test',
			'b@example.com',
			'c@sub.example',
			'd@localhost',
			'geloescht-x@repairhub.invalid'
		]) {
			expect(isUndeliverableAddress(email)).toBe(true);
		}
	});

	it('lets real domains through', () => {
		for (const email of ['anna@gmail.com', 'x@repairhub.de', 'y@example-shop.de']) {
			expect(isUndeliverableAddress(email)).toBe(false);
		}
	});
});
