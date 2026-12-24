import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import { listSavedRequests, sendBatchQuotes, unsaveRequest } from '#lib/server/saved-requests.ts';
import { canSendQuotes } from '#lib/server/payouts.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { limitUser } from '#lib/server/rate-limit.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { batchSummary, parseBatchQuotes, type BatchResult } from '#lib/batch-quotes.ts';

/** The Merkliste (#63): saved requests, and quotes for several of them at once. */
export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const [saved, mayQuote] = await Promise.all([listSavedRequests(user.id), canSendQuotes(user.id)]);
	return { saved, needsPayoutSetup: !mayQuote };
};

export const actions: Actions = {
	unsave: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const requestId = (await event.request.formData()).get('requestId')?.toString() ?? '';
		if (!z.uuid().safeParse(requestId).success) return fail(400, { message: 'Ungültige Anfrage.' });
		await unsaveRequest(user.id, requestId);
		return { unsaved: requestId };
	},

	send: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const items = parseBatchQuotes(await event.request.formData());
		if (!items.length) {
			return fail(400, { message: 'Bitte wähle mindestens eine Anfrage aus.' });
		}
		try {
			requireVerifiedEmail(user);
		} catch (e) {
			return failOnDomainError(e);
		}
		// Titles from before sending: sent requests leave the Merkliste.
		const titles = new Map((await listSavedRequests(user.id)).map((s) => [s.id, s.title]));
		const sent = await sendBatchQuotes(user.id, items, () => limitUser(event, 'quote'));
		const results: (BatchResult & { title: string })[] = sent.map((r) => ({
			...r,
			title: titles.get(r.requestId) ?? 'Anfrage'
		}));
		const summary = batchSummary(results);
		// Some failed: 400, so the form keeps their values; the sent ones are gone already.
		if (results.some((r) => r.status !== 'sent')) return fail(400, { results, summary });
		return { results, summary };
	}
};
