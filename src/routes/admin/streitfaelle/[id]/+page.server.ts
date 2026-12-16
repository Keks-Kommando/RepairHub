import { error, fail } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { decisionSchema, statementSchema } from '#lib/disputes.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { requireAdmin } from '#lib/server/admin.ts';
import {
	addStatement,
	decideDispute,
	executeDispute,
	getDisputeForAdmin
} from '#lib/server/disputes.ts';
import { failOnDomainError } from '#lib/server/errors.ts';

export const load: PageServerLoad = async (event) => {
	requireAdmin(event);
	if (!z.uuid().safeParse(event.params.id).success) error(404, 'Streitfall nicht gefunden');
	const dispute = await getDisputeForAdmin(event.params.id);
	if (!dispute) error(404, 'Streitfall nicht gefunden');
	return { d: dispute };
};

export const actions: Actions = {
	statement: async (event) => {
		const admin = requireAdmin(event);
		const form = await event.request.formData();
		const parsed = statementSchema.safeParse({ body: form.get('body')?.toString() ?? '' });
		if (!parsed.success) return fail(400, { statementErrors: fieldErrors(parsed.error) });
		try {
			await addStatement(event.params.id, { id: admin.id, isAdmin: true }, parsed.data.body);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { done: 'Stellungnahme gespeichert. Beide Seiten wurden benachrichtigt.' };
	},

	/** Carries out a stored decision again after a Stripe error, with the same amounts. */
	retry: async (event) => {
		requireAdmin(event);
		try {
			const result = await executeDispute(event.params.id);
			const held = result.payoutHeld ? ' Die Auszahlung wartet auf das Auszahlungskonto.' : '';
			return { done: `Ausgeführt.${held}` };
		} catch (e) {
			return failOnDomainError(e);
		}
	},

	decide: async (event) => {
		const admin = requireAdmin(event);
		const form = await event.request.formData();
		const raw = {
			decision: form.get('decision')?.toString() ?? '',
			refund: form.get('refund')?.toString() ?? '',
			note: form.get('note')?.toString() ?? ''
		};
		const parsed = decisionSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { decisionValues: raw, decisionErrors: fieldErrors(parsed.error) });
		}
		try {
			const result = await decideDispute(admin.id, event.params.id, parsed.data);
			const held = result.payoutHeld ? ' Die Auszahlung wartet auf das Auszahlungskonto.' : '';
			const stripe = result.viaStripe ? '' : ' (ohne Stripe-Zahlung, nur verbucht)';
			return { done: `Entschieden.${held}${stripe}` };
		} catch (e) {
			return failOnDomainError(e);
		}
	}
};
