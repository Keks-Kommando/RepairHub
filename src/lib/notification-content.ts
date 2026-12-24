import { formatCents } from '#lib/money.ts';
import type { EmailNotificationType } from '#lib/notifications.ts';

/**
 * Everything that can notify a user (#41), with the data the text needs. One event becomes one
 * notification per recipient; `renderNotification` turns it into German text and a link, the same
 * for every channel (in-app now, email with #51).
 */
export type NotificationEvent =
	| {
			type: 'new_quote';
			requestId: string;
			requestTitle: string;
			repairerName: string;
			priceCents: number;
	  }
	| {
			/** #35: a customer sent a request from one of the repairer's listings. */
			type: 'direct_request';
			requestId: string;
			requestTitle: string;
			customerName: string;
			listingTitle: string;
	  }
	| { type: 'quote_accepted'; orderId: string; requestTitle: string }
	| { type: 'quote_rejected'; requestId: string; requestTitle: string }
	| {
			type:
				| 'order_paid'
				| 'order_in_progress'
				| 'order_repaired'
				| 'order_completed'
				| 'order_cancelled';
			orderId: string;
			requestTitle: string;
			/** Who gets it: the text differs for customer and repairer. */
			role: 'customer' | 'repairer';
			/** Done by the system (cron, Stripe) rather than the other party. */
			automatic?: boolean;
			autoConfirmAt?: Date | null;
			reason?: string | null;
	  }
	| { type: 'order_refunded'; orderId: string; requestTitle: string; amountCents: number }
	| { type: 'new_message'; conversationId: string; senderName: string; preview: string }
	| { type: 'new_review'; orderId: string; authorName: string; requestTitle: string }
	| { type: 'payout_sent'; orderId: string; requestTitle: string; amountCents: number }
	| { type: 'auto_confirm_reminder'; orderId: string; requestTitle: string; autoConfirmAt: Date }
	| {
			type: 'report_resolved';
			reportId: string;
			/** E.g. "Anfrage", "Nachricht": what was reported. */
			targetLabel: string;
			/** True when the admin took action, false when they saw no breach. */
			actionTaken: boolean;
			note?: string | null;
	  }
	| {
			type: 'dispute_opened';
			orderId: string;
			disputeId: string;
			requestTitle: string;
			/** Admins get a link to the admin view. */
			forAdmin: boolean;
	  }
	| {
			type: 'dispute_statement';
			orderId: string;
			disputeId: string;
			requestTitle: string;
			authorLabel: string;
			preview: string;
			forAdmin: boolean;
	  }
	| {
			type: 'dispute_resolved';
			orderId: string;
			requestTitle: string;
			role: 'customer' | 'repairer';
			/** What this person gets: refund for the customer, payout for the repairer. */
			amountCents: number;
	  };

export type NotificationKind = NotificationEvent['type'];

export type NotificationContent = {
	type: NotificationKind;
	title: string;
	body: string | null;
	href: string;
	/** Unread notifications with the same key are bundled into one. */
	groupKey: string | null;
	/** Only ever sent once per user and key, e.g. a reminder the daily cron could repeat. */
	once: boolean;
};

/** The email preference (Technical.md 3.12) each kind falls under, for the email channel (#51). */
export const emailPreferenceOf: Record<NotificationKind, EmailNotificationType | null> = {
	new_quote: 'newQuote',
	direct_request: 'directRequest',
	quote_accepted: 'quoteDecision',
	quote_rejected: 'quoteDecision',
	order_paid: 'orderStatus',
	order_in_progress: 'orderStatus',
	order_repaired: 'orderStatus',
	order_completed: 'orderStatus',
	order_cancelled: 'orderStatus',
	order_refunded: 'orderStatus',
	new_message: 'newMessage',
	new_review: null,
	payout_sent: 'payout',
	auto_confirm_reminder: 'autoConfirmReminder',
	report_resolved: null,
	dispute_opened: 'orderStatus',
	dispute_statement: 'orderStatus',
	dispute_resolved: 'orderStatus'
};

const PREVIEW_LENGTH = 120;
const quoted = (title: string) => `„${title}“`;
const day = (date: Date) =>
	date.toLocaleDateString('de-DE', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		// Servers run in UTC; the date has to be the one in Germany.
		timeZone: 'Europe/Berlin'
	});

/** Shortens a chat message for the notification, on a word boundary. */
export function messagePreview(text: string, max = PREVIEW_LENGTH): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	if (flat.length <= max) return flat;
	const cut = flat.slice(0, max);
	const lastSpace = cut.lastIndexOf(' ');
	return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()} …`;
}

export function renderNotification(event: NotificationEvent): NotificationContent {
	const base = { type: event.type, groupKey: null, once: false };
	switch (event.type) {
		case 'new_quote':
			return {
				...base,
				title: `Neues Angebot für ${quoted(event.requestTitle)}`,
				body: `${event.repairerName} bietet die Reparatur für ${formatCents(event.priceCents)} an.`,
				href: `/anfragen/${event.requestId}#angebote`
			};
		case 'direct_request':
			return {
				...base,
				title: `Direktanfrage: ${quoted(event.requestTitle)}`,
				body: `${event.customerName} fragt dich über deine Leistung ${quoted(event.listingTitle)} an. Nur du siehst diese Anfrage.`,
				href: `/anfragen/${event.requestId}`
			};
		case 'quote_accepted':
			return {
				...base,
				title: `Dein Angebot für ${quoted(event.requestTitle)} wurde angenommen`,
				body: 'Sobald bezahlt ist, kann es losgehen.',
				href: `/auftraege/${event.orderId}`
			};
		case 'quote_rejected':
			return {
				...base,
				title: `Dein Angebot für ${quoted(event.requestTitle)} wurde nicht gewählt`,
				body: 'Der Auftraggeber hat sich für ein anderes Angebot entschieden.',
				href: `/anfragen/${event.requestId}`
			};
		case 'order_paid':
			return {
				...base,
				title:
					event.role === 'repairer'
						? `${quoted(event.requestTitle)} ist bezahlt`
						: `Zahlung für ${quoted(event.requestTitle)} eingegangen`,
				body:
					event.role === 'repairer'
						? 'Du kannst loslegen. Das Geld wird nach der Bestätigung ausgezahlt.'
						: 'Der Reparateur meldet sich wegen der Übergabe.',
				href: `/auftraege/${event.orderId}`
			};
		case 'order_in_progress':
			return {
				...base,
				title: `${quoted(event.requestTitle)} wird repariert`,
				body: 'Der Reparateur hat dein Gerät erhalten und angefangen.',
				href: `/auftraege/${event.orderId}`
			};
		case 'order_repaired':
			return {
				...base,
				title: `${quoted(event.requestTitle)} ist repariert`,
				body: event.autoConfirmAt
					? `Bitte bestätige, sobald du dein Gerät zurück hast. Sonst gilt der Auftrag am ${day(event.autoConfirmAt)} automatisch als bestätigt.`
					: 'Bitte bestätige, sobald du dein Gerät zurück hast.',
				href: `/auftraege/${event.orderId}`
			};
		case 'order_completed':
			return {
				...base,
				title: `${quoted(event.requestTitle)} ist abgeschlossen`,
				body:
					event.role === 'repairer'
						? event.automatic
							? 'Automatisch bestätigt, weil keine Rückmeldung kam. Du kannst jetzt bewerten.'
							: 'Der Auftraggeber hat bestätigt. Du kannst jetzt bewerten.'
						: event.automatic
							? 'Automatisch bestätigt, weil keine Rückmeldung kam. Du kannst jetzt bewerten.'
							: 'Du kannst jetzt bewerten.',
				href: `/auftraege/${event.orderId}`
			};
		case 'order_cancelled':
			return {
				...base,
				title: `${quoted(event.requestTitle)} wurde storniert`,
				body:
					event.reason ||
					(event.automatic ? 'Automatisch storniert.' : 'Die andere Seite hat storniert.'),
				href: `/auftraege/${event.orderId}`
			};
		case 'order_refunded':
			return {
				...base,
				title: `Erstattung für ${quoted(event.requestTitle)}`,
				body: `${formatCents(event.amountCents)} werden erstattet. Die Gutschrift dauert je nach Zahlungsart ein paar Tage.`,
				href: `/auftraege/${event.orderId}`
			};
		case 'new_message':
			return {
				...base,
				title: `Neue Nachricht von ${event.senderName}`,
				body: messagePreview(event.preview),
				href: `/nachrichten/${event.conversationId}`,
				groupKey: `chat:${event.conversationId}`
			};
		case 'new_review':
			return {
				...base,
				title: `${event.authorName} hat dich bewertet`,
				body: `Für ${quoted(event.requestTitle)}. Ihr seht beide Bewertungen, sobald du auch bewertet hast oder 14 Tage um sind.`,
				href: `/auftraege/${event.orderId}#bewertung`
			};
		case 'payout_sent':
			return {
				...base,
				title: `${formatCents(event.amountCents)} ausgezahlt`,
				body: `Für ${quoted(event.requestTitle)}. Die Gutschrift auf deinem Konto dauert ein paar Tage.`,
				href: `/auftraege/${event.orderId}`
			};
		case 'auto_confirm_reminder':
			return {
				...base,
				title: `Bitte bestätige ${quoted(event.requestTitle)}`,
				body: `Ist dein Gerät zurück und alles in Ordnung? Am ${day(event.autoConfirmAt)} wird der Auftrag sonst automatisch bestätigt und der Reparateur bezahlt.`,
				href: `/auftraege/${event.orderId}`,
				groupKey: `reminder:${event.orderId}`,
				once: true
			};
		case 'report_resolved':
			return {
				...base,
				title: `Deine Meldung (${event.targetLabel}) wurde bearbeitet`,
				body:
					event.note ||
					(event.actionTaken
						? 'Danke! Wir haben Maßnahmen ergriffen.'
						: 'Danke! Wir haben es geprüft und keinen Verstoß festgestellt.'),
				href: '/benachrichtigungen'
			};
		case 'dispute_opened':
			return {
				...base,
				title: `Problem gemeldet: ${quoted(event.requestTitle)}`,
				body: event.forAdmin
					? 'Ein Auftraggeber hat einen Streitfall eröffnet. Bitte prüfen und entscheiden.'
					: 'Der Auftraggeber hat ein Problem gemeldet. Bestätigung und Auszahlung ruhen, bis RepairHub entschieden hat. Bitte schildere deine Sicht.',
				href: event.forAdmin
					? `/admin/streitfaelle/${event.disputeId}`
					: `/auftraege/${event.orderId}#problem`
			};
		case 'dispute_statement':
			return {
				...base,
				title: `${event.authorLabel} zum Problem bei ${quoted(event.requestTitle)}`,
				body: messagePreview(event.preview),
				href: event.forAdmin
					? `/admin/streitfaelle/${event.disputeId}`
					: `/auftraege/${event.orderId}#problem`,
				groupKey: `dispute:${event.disputeId}`
			};
		case 'dispute_resolved':
			return {
				...base,
				title: `Entscheidung zu ${quoted(event.requestTitle)}`,
				body:
					event.amountCents > 0
						? event.role === 'customer'
							? `${formatCents(event.amountCents)} werden dir erstattet. Die Begründung steht beim Auftrag.`
							: `${formatCents(event.amountCents)} werden an dich ausgezahlt. Die Begründung steht beim Auftrag.`
						: event.role === 'customer'
							? 'Es gibt keine Erstattung. Die Begründung steht beim Auftrag.'
							: 'Es gibt keine Auszahlung. Die Begründung steht beim Auftrag.',
				href: `/auftraege/${event.orderId}#problem`
			};
	}
}
