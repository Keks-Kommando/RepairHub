import type { Actions, PageServerLoad } from './$types';
import { renderEmail } from '#lib/email.ts';
import { DomainError } from '#lib/server/errors.ts';
import {
	listOutbox,
	mailConfigured,
	mailOrigin,
	mailSender,
	missingMailSettings,
	sendMailNow
} from '#lib/server/mail.ts';
import { logAction, requireSuperAdmin, superAction } from '#lib/server/superadmin.ts';
import { google, googleRedirectUris } from '#lib/server/app-origin.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';
import { paymentsSwitchedOff, setPaymentsOff } from '#lib/server/settings.ts';

export const load: PageServerLoad = async (event) => {
	requireSuperAdmin(event);
	return {
		configured: mailConfigured,
		missing: missingMailSettings(),
		sender: mailSender,
		origin: mailOrigin,
		outbox: await listOutbox(50),
		google: { ...google, redirectUris: googleRedirectUris() },
		payments: { stripeEnabled, off: await paymentsSwitchedOff() }
	};
};

export const actions: Actions = {
	/** Switches Stripe Checkout off (orders count as paid, no money moves) or back on. */
	payments: (event) =>
		superAction(event, async (actor, form) => {
			const off = form.get('off') === 'true';
			await setPaymentsOff(off, actor.id);
			await logAction(
				actor.id,
				off ? 'Zahlungen ausgeschaltet' : 'Zahlungen eingeschaltet',
				'Stripe'
			);
			return off
				? 'Zahlungen sind aus: „Jetzt bezahlen“ überspringt Stripe, es wird nichts abgebucht.'
				: 'Zahlungen sind wieder an: Kunden zahlen über Stripe.';
		}),
	/** Sends a test email to the super admin's own address. Only once sending is set up. */
	test: (event) =>
		superAction(event, async (actor) => {
			if (!mailConfigured) {
				throw new DomainError('E-Mail-Versand ist noch nicht eingerichtet (siehe Schritte oben).');
			}
			const result = await sendMailNow({
				to: actor.email,
				userId: actor.id,
				kind: 'test',
				email: renderEmail(
					{
						subject: 'Test-E-Mail von RepairHub',
						heading: 'Der E-Mail-Versand funktioniert',
						paragraphs: [
							`Hallo ${actor.name},`,
							'diese Test-E-Mail kam über Resend. Benachrichtigungen, Passwort-Zurücksetzen und E-Mail-Bestätigung sind damit aktiv.'
						],
						button: { label: 'Zum Admin-Bereich', url: '/admin/einrichtung' },
						footer: 'account'
					},
					mailOrigin
				)
			});
			await logAction(actor.id, 'Test-E-Mail gesendet', actor.email, {
				Ergebnis: result.status
			});
			if (result.status !== 'sent') throw new DomainError(`Nicht gesendet: ${result.reason}`);
			return `Test-E-Mail an ${actor.email} gesendet.`;
		})
};
