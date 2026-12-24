import { error, fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import { closeRequest, getRequest, renewRequest } from '#lib/server/requests.ts';
import {
	createQuote,
	getLatestOwnQuote,
	listQuotesForRequest,
	withdrawQuote
} from '#lib/server/quotes.ts';
import { acceptQuote, getActiveOrderIdForRequest, startPayment } from '#lib/server/orders.ts';
import { STRIPE_CHECKOUT } from '#lib/server/payments.ts';
import { getConversationIdFor, startConversation } from '#lib/server/conversations.ts';
import { DomainError, failOnDomainError } from '#lib/server/errors.ts';
import { limitUser } from '#lib/server/rate-limit.ts';
import { canSendQuotes } from '#lib/server/payouts.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { canViewRequest } from '#lib/request-visibility.ts';
import { quoteSchema } from '#lib/schemas/quote.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!z.uuid().safeParse(params.id).success) error(404, 'Anfrage nicht gefunden');

	const request = await getRequest(params.id);
	if (!request) error(404, 'Anfrage nicht gefunden');

	const userId = locals.user?.id;
	const isOwner = userId === request.customerId;
	// Hidden after a report (#52), or a direct request to someone else (#35): 404, so the page
	// doesn't even confirm it exists.
	if (!canViewRequest(request, locals.user)) error(404, 'Anfrage nicht gefunden');

	if (isOwner) {
		const [quotes, orderId] = await Promise.all([
			listQuotesForRequest(request.id),
			getActiveOrderIdForRequest(request.id)
		]);
		return {
			request,
			isOwner,
			quotes,
			orderId,
			ownQuote: null,
			conversationId: null,
			needsPayoutSetup: false
		};
	}

	const [ownQuote, conversationId, mayQuote] = userId
		? await Promise.all([
				getLatestOwnQuote(request.id, userId),
				getConversationIdFor(request.id, userId),
				canSendQuotes(userId)
			])
		: [null, null, true];
	return {
		request,
		isOwner,
		quotes: [],
		orderId: null,
		ownQuote,
		conversationId,
		// Repairers need a payout account before quoting (Technical.md 3.5).
		needsPayoutSetup: !mayQuote
	};
};

export const actions: Actions = {
	close: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		try {
			await closeRequest(event.params.id, user.id);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { closed: true };
	},

	renew: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		try {
			await renewRequest(event.params.id, user.id);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { renewed: true };
	},

	quote: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const raw = {
			price: formData.get('price')?.toString() ?? '',
			estimatedDays: formData.get('estimatedDays')?.toString() ?? '',
			handoverMode: formData.get('handoverMode')?.toString() ?? '',
			includesReturnShipping: formData.get('includesReturnShipping') === 'on',
			message: formData.get('message')?.toString() ?? '',
			partsNote: formData.get('partsNote')?.toString() ?? ''
		};

		const parsed = quoteSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		}

		try {
			requireVerifiedEmail(user);
			await limitUser(event, 'quote');
			await createQuote(user.id, event.params.id, parsed.data);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { quoteSent: true };
	},

	ask: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		let conversationId: string;
		try {
			requireVerifiedEmail(user);
			// Only new conversations count; reopening an existing one is free.
			if (!(await getConversationIdFor(event.params.id, user.id))) {
				await limitUser(event, 'conversation');
			}
			conversationId = await startConversation(user.id, event.params.id);
		} catch (e) {
			return failOnDomainError(e);
		}
		return redirect(303, `/nachrichten/${conversationId}`);
	},

	withdraw: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const quoteId = (await event.request.formData()).get('quoteId')?.toString() ?? '';
		if (!z.uuid().safeParse(quoteId).success) return fail(400, { message: 'Ungültiges Angebot.' });

		try {
			await withdrawQuote(user.id, quoteId);
		} catch (e) {
			return failOnDomainError(e);
		}
	},

	accept: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const quoteId = (await event.request.formData()).get('quoteId')?.toString() ?? '';
		if (!z.uuid().safeParse(quoteId).success) return fail(400, { message: 'Ungültiges Angebot.' });

		let orderId: string;
		try {
			orderId = await acceptQuote(user.id, quoteId);
		} catch (e) {
			return failOnDomainError(e);
		}
		// Straight on to Stripe Checkout. If that fails, the order page offers to try again.
		let checkoutUrl: string | null;
		try {
			checkoutUrl = await startPayment(orderId, user, event.url.origin);
		} catch (e) {
			if (!(e instanceof DomainError)) throw e;
			return redirect(303, `/auftraege/${orderId}?zahlung=fehler`);
		}
		return checkoutUrl
			? redirect(303, checkoutUrl, STRIPE_CHECKOUT)
			: redirect(303, `/auftraege/${orderId}`);
	}
};
