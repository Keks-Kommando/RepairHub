import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import { requireVerifiedEmail } from '#lib/server/auth.ts';
import {
	cancelOrder,
	confirmCompleted,
	getOrderForUser,
	markInProgress,
	markRepaired,
	releasePayout,
	setOutboundTracking,
	startPayment,
	syncPayment
} from '#lib/server/orders.ts';
import { DomainError, failOnDomainError } from '#lib/server/errors.ts';
import { STRIPE_CHECKOUT } from '#lib/server/payments.ts';
import { paymentsActive } from '#lib/server/settings.ts';
import { createReview, getOrderReviews } from '#lib/server/reviews.ts';
import { fieldErrors } from '#lib/schemas/form.ts';
import { reviewSchema } from '#lib/schemas/review.ts';
import { loginUrl } from '#lib/server/redirect.ts';
import { limitUser } from '#lib/server/rate-limit.ts';
import { ADDRESS_VISIBLE_STATUSES, addressCardsFor, ownAddressNeeded } from '#lib/address.ts';
import { getAddressesOf } from '#lib/server/addresses.ts';
import { DISPUTABLE_STATUSES, openDisputeSchema, statementSchema } from '#lib/disputes.ts';
import { addStatement, getDisputeForOrder, openDispute } from '#lib/server/disputes.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	if (!z.uuid().safeParse(event.params.id).success) error(404, 'Auftrag nicht gefunden');

	let order = await getOrderForUser(event.params.id, user.id);
	if (!order) error(404, 'Auftrag nicht gefunden');

	// Ask Stripe directly instead of waiting for the webhook: the customer may just be back from
	// Checkout, and locally no webhook arrives at all. Same for a payout that was held.
	const { status, stripeCheckoutSessionId, stripePaymentIntentId, stripeTransferId } = order.order;
	const needsPaymentSync = status === 'awaiting_payment' && stripeCheckoutSessionId;
	const heldPayout = status === 'completed' && stripePaymentIntentId && !stripeTransferId;
	if (needsPaymentSync || heldPayout) {
		try {
			if (needsPaymentSync) await syncPayment(order.order.id);
			else await releasePayout(order.order.id);
			order = (await getOrderForUser(event.params.id, user.id)) ?? order;
		} catch (e) {
			if (!(e instanceof DomainError)) throw e;
		}
	}

	const [reviews, dispute] = await Promise.all([
		getOrderReviews(order.order.id, user.id, order.order.completedAt),
		getDisputeForOrder(order.order.id)
	]);
	const o = order.order;
	const role = o.customerId === user.id ? ('customer' as const) : ('repairer' as const);

	// #17, #45: only from payment on, and only the address this handover needs. Nothing is
	// read from user_address before that.
	let addressCards: ReturnType<typeof addressCardsFor> = [];
	let ownAddressMissing = false;
	if (ADDRESS_VISIBLE_STATUSES.includes(o.status)) {
		const saved = await getAddressesOf([o.customerId, o.repairerId]);
		const empty = { main: null, shipping: null };
		addressCards = addressCardsFor({
			mode: o.handoverMode,
			status: o.status,
			viewer: role,
			customer: saved.get(o.customerId) ?? empty,
			repairer: saved.get(o.repairerId) ?? empty
		});
		const own = saved.get(user.id) ?? empty;
		const needed = ownAddressNeeded(o.handoverMode, role);
		ownAddressMissing = needed !== null && !own.main && !(needed === 'parcel' && own.shipping);
	}
	return {
		...order,
		// Payment state for the price box, without handing Stripe IDs to the browser.
		order: {
			...o,
			stripeCheckoutSessionId: null,
			stripePaymentIntentId: null,
			stripeTransferId: null,
			stripeRefundId: null
		},
		payment: {
			viaStripe: Boolean(o.stripePaymentIntentId),
			refunded: Boolean(o.stripeRefundId),
			paidOut: Boolean(o.stripeTransferId),
			payoutHeld:
				o.status === 'completed' && Boolean(o.stripePaymentIntentId) && !o.stripeTransferId
		},
		// Payments switched off by the super admin: the pay button skips Stripe (demo mode).
		paymentsSkipped: o.status === 'awaiting_payment' && !(await paymentsActive()),
		paymentNotice: event.url.searchParams.get('zahlung'),
		reviews,
		addressCards,
		ownAddressMissing,
		dispute,
		canDispute: role === 'customer' && !dispute && DISPUTABLE_STATUSES.includes(o.status),
		role
	} as const;
};

const textField = (formData: FormData, name: string, max: number) =>
	formData.get(name)?.toString().trim().slice(0, max) ?? '';

/** Runs one order action for the logged-in user and turns rule violations into form errors. */
async function run(
	event: RequestEvent<{ id: string }>,
	action: (orderId: string, userId: string, formData: FormData) => Promise<unknown>
) {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	if (!z.uuid().safeParse(event.params.id).success)
		return fail(404, { message: 'Nicht gefunden.' });

	try {
		await action(event.params.id, user.id, await event.request.formData());
	} catch (e) {
		return failOnDomainError(e);
	}
}

export const actions: Actions = {
	/** #53: the customer reports a problem; the order goes to `disputed`. */
	dispute: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const form = await event.request.formData();
		const raw = {
			reason: form.get('reason')?.toString() ?? '',
			details: form.get('details')?.toString() ?? ''
		};
		const parsed = openDisputeSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { disputeValues: raw, disputeErrors: fieldErrors(parsed.error) });
		}
		try {
			await openDispute(event.params.id, user.id, parsed.data);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { disputeOpened: true };
	},

	statement: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const form = await event.request.formData();
		const parsed = statementSchema.safeParse({ body: form.get('body')?.toString() ?? '' });
		if (!parsed.success) {
			return fail(400, { statementErrors: fieldErrors(parsed.error) });
		}
		const dispute = await getDisputeForOrder(event.params.id);
		if (!dispute) return fail(404, { message: 'Streitfall nicht gefunden.' });
		try {
			requireVerifiedEmail(user);
			await limitUser(event, 'message');
			await addStatement(dispute.id, { id: user.id, isAdmin: user.isAdmin }, parsed.data.body);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { statementSaved: true };
	},

	start: (event) => run(event, (id, userId) => markInProgress(id, userId)),
	repaired: (event) =>
		run(event, (id, userId, f) => markRepaired(id, userId, textField(f, 'returnTracking', 100))),
	confirm: (event) => run(event, (id, userId) => confirmCompleted(id, userId)),
	cancel: (event) =>
		run(event, (id, userId, f) => cancelOrder(id, userId, textField(f, 'reason', 500))),
	review: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const formData = await event.request.formData();
		const raw = {
			rating: formData.get('rating')?.toString() ?? '',
			text: formData.get('text')?.toString() ?? ''
		};
		const parsed = reviewSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { reviewValues: raw, reviewErrors: fieldErrors(parsed.error) });
		}
		try {
			await limitUser(event, 'review');
			await createReview(event.params.id, user.id, parsed.data);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { reviewed: true };
	},
	pay: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		if (!z.uuid().safeParse(event.params.id).success)
			return fail(404, { message: 'Nicht gefunden.' });

		let url: string | null;
		try {
			url = await startPayment(event.params.id, user, event.url.origin);
		} catch (e) {
			return failOnDomainError(e);
		}
		return url ? redirect(303, url, STRIPE_CHECKOUT) : redirect(303, event.url.pathname);
	},
	tracking: (event) =>
		run(event, async (id, userId, f) => {
			const tracking = textField(f, 'outboundTracking', 100);
			if (tracking) await setOutboundTracking(id, userId, tracking);
		})
};
