import { describe, expect, it } from 'vitest';
import { messagePreview, renderNotification } from './notification-content.ts';

describe('renderNotification', () => {
	it('links a new quote to the quotes on the request', () => {
		const n = renderNotification({
			type: 'new_quote',
			requestId: 'r1',
			requestTitle: 'Toaster',
			repairerName: 'Anna',
			priceCents: 4990
		});
		expect(n.title).toBe('Neues Angebot für „Toaster“');
		expect(n.body?.replace(/\s/g, ' ')).toBe('Anna bietet die Reparatur für 49,90 € an.');
		expect(n.href).toBe('/anfragen/r1#angebote');
		expect(n.groupKey).toBeNull();
	});

	it('words order updates for the role that receives them', () => {
		const event = { type: 'order_paid', orderId: 'o1', requestTitle: 'Toaster' } as const;
		expect(renderNotification({ ...event, role: 'repairer' }).title).toBe('„Toaster“ ist bezahlt');
		expect(renderNotification({ ...event, role: 'customer' }).title).toBe(
			'Zahlung für „Toaster“ eingegangen'
		);
	});

	it('says when an order was confirmed automatically', () => {
		const n = renderNotification({
			type: 'order_completed',
			orderId: 'o1',
			requestTitle: 'Toaster',
			role: 'customer',
			automatic: true
		});
		expect(n.body).toContain('Automatisch bestätigt');
	});

	it('uses the cancel reason when there is one', () => {
		const event = {
			type: 'order_cancelled',
			orderId: 'o1',
			requestTitle: 'Toaster',
			role: 'customer'
		} as const;
		expect(renderNotification({ ...event, reason: 'Teil nicht lieferbar' }).body).toBe(
			'Teil nicht lieferbar'
		);
		expect(renderNotification(event).body).toBe('Die andere Seite hat storniert.');
	});

	it('bundles chat messages per conversation', () => {
		const n = renderNotification({
			type: 'new_message',
			conversationId: 'c1',
			senderName: 'Anna',
			preview: 'Hallo!'
		});
		expect(n.groupKey).toBe('chat:c1');
		expect(n.once).toBe(false);
	});

	it('sends the auto-confirm reminder only once per order', () => {
		const n = renderNotification({
			type: 'auto_confirm_reminder',
			orderId: 'o1',
			requestTitle: 'Toaster',
			autoConfirmAt: new Date('2026-12-20T12:00:00Z')
		});
		expect(n).toMatchObject({ groupKey: 'reminder:o1', once: true, href: '/auftraege/o1' });
		expect(n.body).toContain('Dezember');
	});
});

describe('messagePreview', () => {
	it('keeps short messages and flattens line breaks', () => {
		expect(messagePreview('Hallo\n\n  wie geht’s?')).toBe('Hallo wie geht’s?');
	});

	it('cuts long messages on a word boundary', () => {
		const text = 'wort '.repeat(40);
		const preview = messagePreview(text, 50);
		expect(preview.endsWith(' …')).toBe(true);
		expect(preview.length).toBeLessThanOrEqual(52);
		expect(preview).not.toMatch(/wor …$/);
	});
});
