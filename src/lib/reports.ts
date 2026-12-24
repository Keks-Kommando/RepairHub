// Reports (#52): labels and the form schema, shared by the "Melden" dialog and the server.
import { z } from 'zod';

export const reportReasons = ['spam', 'fraud', 'abuse', 'contact', 'other'] as const;
export type ReportReason = (typeof reportReasons)[number];

export const reportReasonLabels: Record<ReportReason, string> = {
	spam: 'Spam',
	fraud: 'Betrug',
	abuse: 'Beleidigung',
	contact: 'Kontaktdaten / Umgehung der Plattform',
	other: 'Sonstiges'
};

export const reportTargets = ['request', 'user', 'review', 'message', 'listing'] as const;
export type ReportTarget = (typeof reportTargets)[number];

export const reportTargetLabels: Record<ReportTarget, string> = {
	request: 'Anfrage',
	user: 'Nutzer',
	review: 'Bewertung',
	message: 'Nachricht',
	listing: 'Leistung'
};

export const REPORT_DETAILS_MAX = 1000;

export const reportSchema = z
	.object({
		targetType: z.enum(reportTargets),
		targetId: z.string().trim().min(1).max(64),
		reason: z.enum(reportReasons, { message: 'Bitte einen Grund wählen' }),
		details: z.string().trim().max(REPORT_DETAILS_MAX, `Höchstens ${REPORT_DETAILS_MAX} Zeichen`)
	})
	.refine((r) => r.reason !== 'other' || r.details.length >= 10, {
		message: 'Bitte beschreib kurz, worum es geht',
		path: ['details']
	})
	.refine((r) => r.targetType === 'user' || z.uuid().safeParse(r.targetId).success, {
		message: 'Ungültiges Ziel',
		path: ['targetId']
	});

export type ReportInput = z.output<typeof reportSchema>;
