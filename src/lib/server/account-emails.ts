// Account emails (#11, #10) the user can't switch off. The links carry a token, so the
// outbox never stores their body (sendMailNow with `sensitive`).
import { renderEmail } from '#lib/email.ts';
import { mailOrigin } from '#lib/server/mail.ts';

export function passwordResetEmail(name: string, token: string) {
	return renderEmail(
		{
			subject: 'Passwort zurücksetzen – RepairHub',
			heading: 'Neues Passwort wählen',
			paragraphs: [
				`Hallo ${name},`,
				'jemand (hoffentlich du) möchte das Passwort für dein RepairHub-Konto zurücksetzen.'
			],
			button: {
				label: 'Neues Passwort wählen',
				url: `/passwort-zuruecksetzen?token=${encodeURIComponent(token)}`
			},
			note: 'Der Link gilt 1 Stunde und nur einmal. Wenn du das nicht warst, ignoriere diese E-Mail: dein Passwort bleibt, wie es ist.',
			footer: 'account'
		},
		mailOrigin
	);
}

export function verifyEmailEmail(name: string, token: string) {
	return renderEmail(
		{
			subject: 'Bitte bestätige deine E-Mail – RepairHub',
			heading: 'Willkommen bei RepairHub!',
			paragraphs: [
				`Hallo ${name},`,
				'bitte bestätige kurz deine E-Mail-Adresse. Danach kannst du Anfragen stellen, Angebote schicken und Nachrichten schreiben.'
			],
			button: {
				label: 'E-Mail bestätigen',
				url: `/email-bestaetigen?token=${encodeURIComponent(token)}`
			},
			note: 'Der Link gilt 24 Stunden. Wenn du dich nicht bei RepairHub registriert hast, ignoriere diese E-Mail.',
			footer: 'account'
		},
		mailOrigin
	);
}
