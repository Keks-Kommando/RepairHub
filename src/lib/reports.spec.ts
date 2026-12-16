import { describe, expect, it } from 'vitest';
import { renderNotification } from './notification-content.ts';
import { reportSchema } from './reports.ts';

const id = '11111111-1111-4111-8111-111111111111';

describe('report form', () => {
	it('accepts a reason without text', () => {
		const r = reportSchema.safeParse({
			targetType: 'request',
			targetId: id,
			reason: 'spam',
			details: ''
		});
		expect(r.success).toBe(true);
	});

	it('wants a short description for "Sonstiges"', () => {
		const r = reportSchema.safeParse({
			targetType: 'request',
			targetId: id,
			reason: 'other',
			details: 'hm'
		});
		expect(r.error?.issues[0].path).toEqual(['details']);
	});

	it('takes text user ids but uuids for everything else', () => {
		const user = {
			targetType: 'user',
			targetId: 'CIML2ghZ6VSjuZtHzShwSbXssNXtnThs',
			reason: 'fraud',
			details: ''
		};
		expect(reportSchema.safeParse(user).success).toBe(true);
		expect(reportSchema.safeParse({ ...user, targetType: 'message' }).success).toBe(false);
	});

	it('refuses unknown reasons and targets', () => {
		expect(
			reportSchema.safeParse({ targetType: 'order', targetId: id, reason: 'spam', details: '' })
				.success
		).toBe(false);
		expect(
			reportSchema.safeParse({ targetType: 'review', targetId: id, reason: 'rude', details: '' })
				.success
		).toBe(false);
	});
});

describe('report resolved notification', () => {
	const base = { type: 'report_resolved', reportId: id, targetLabel: 'Anfrage' } as const;

	it('says whether something was done', () => {
		expect(renderNotification({ ...base, actionTaken: true }).body).toMatch(/Maßnahmen/);
		expect(renderNotification({ ...base, actionTaken: false }).body).toMatch(/keinen Verstoß/);
		expect(renderNotification({ ...base, actionTaken: true }).title).toBe(
			'Deine Meldung (Anfrage) wurde bearbeitet'
		);
	});

	it("shows the admin's note when there is one", () => {
		expect(renderNotification({ ...base, actionTaken: true, note: 'Ausgeblendet.' }).body).toBe(
			'Ausgeblendet.'
		);
	});
});
