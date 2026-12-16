// Emails for account events (#51) that are not in-app notifications.
import { renderEmail } from '#lib/email.ts';
import { mailOrigin, sendMailNow } from '#lib/server/mail.ts';

/** After a user deleted their own account (#16): "Dein Konto wurde gelöscht". */
export async function onAccountDeleted(contact: { email: string; name: string }) {
	await sendMailNow({
		to: contact.email,
		// The account is gone; the row stays only until the 30-day cleanup.
		userId: null,
		kind: 'account_deleted',
		email: renderEmail(
			{
				subject: 'Dein RepairHub-Konto wurde gelöscht',
				heading: 'Dein Konto ist gelöscht',
				paragraphs: [
					`Hallo ${contact.name},`,
					'wie gewünscht haben wir dein RepairHub-Konto gelöscht: Anfragen, Angebote, Fotos, Adresse und Anmeldedaten sind entfernt.',
					'Abgeschlossene Aufträge und Bewertungen bleiben für die andere Seite und die Buchhaltung erhalten, aber ohne deinen Namen, als „Gelöschter Nutzer“.',
					'Danke, dass du repariert statt weggeworfen hast.'
				],
				footer: 'account'
			},
			mailOrigin
		)
	}).catch((e) => console.error('[mail] account_deleted', e));
}
