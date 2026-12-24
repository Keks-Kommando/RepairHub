// payments.ts against a fake Stripe SDK: which calls go out, with which idempotency keys, and how
// Stripe errors come back. Amounts and line items of the Checkout page are left to the service-fee
// work (exp/service-fee), which changes them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetStripeClient, stripeClient, stripeSdkError } from '../../test/fake-stripe-sdk.ts';

vi.mock('stripe', () => import('../../test/fake-stripe-sdk.ts'));
vi.mock('$app/env/private', () => ({
	STRIPE_SECRET_KEY: 'sk_test_unit_fake',
	STRIPE_WEBHOOK_SECRET: '',
	REQUIRE_PAYOUT_ACCOUNT: false
}));

const {
	createCheckoutSession,
	expireCheckoutSession,
	findDisputeRefund,
	findOrderTransfer,
	refundPayment,
	transferPayout
} = await import('#lib/server/payments.ts');
const { StripeCallError } = await import('#lib/server/stripe.ts');

beforeEach(resetStripeClient);
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('createCheckoutSession', () => {
	it('ties the page to the order and expires it after an hour', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-01T10:00:00.900Z'));
		stripeClient.checkout.sessions.create.mockResolvedValue({ id: 'cs_1' });
		await createCheckoutSession({
			orderId: 'o1',
			title: 'x'.repeat(300),
			priceCents: 5000,
			serviceFeeCents: 100,
			customerEmail: 'k@example.invalid',
			origin: 'https://repairhub.test'
		});
		const [params] = stripeClient.checkout.sessions.create.mock.calls[0];
		expect(params).toMatchObject({
			mode: 'payment',
			client_reference_id: 'o1',
			customer_email: 'k@example.invalid',
			metadata: { order_id: 'o1' },
			payment_intent_data: { transfer_group: 'order_o1', metadata: { order_id: 'o1' } },
			// Whole seconds, rounded down.
			expires_at: Date.UTC(2026, 11, 1, 11) / 1000,
			success_url: 'https://repairhub.test/auftraege/o1?zahlung=erfolgreich',
			cancel_url: 'https://repairhub.test/auftraege/o1'
		});
		// Stripe allows at most 250 characters for a product name.
		expect(params.line_items[0].price_data.product_data.name).toHaveLength(250);
		// Repair price and service fee are two line items; together they are what the customer pays.
		expect(
			params.line_items.map(
				(i: { price_data: { unit_amount: number } }) => i.price_data.unit_amount
			)
		).toEqual([5000, 100]);
		expect(params.line_items[1].price_data.product_data.name).toBe('Servicegebühr (Käuferschutz)');
	});

	it('has no fee line item when the order has no service fee (old orders)', async () => {
		stripeClient.checkout.sessions.create.mockResolvedValue({ id: 'cs_2' });
		await createCheckoutSession({
			orderId: 'o2',
			title: 't',
			priceCents: 5000,
			serviceFeeCents: 0,
			customerEmail: 'k@example.invalid',
			origin: 'https://repairhub.test'
		});
		const [params] = stripeClient.checkout.sessions.create.mock.calls[0];
		expect(params.line_items).toHaveLength(1);
	});

	it('turns an SDK error into a message for the user', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stripeClient.checkout.sessions.create.mockRejectedValue(stripeSdkError('Invalid API Key'));
		const err = await createCheckoutSession({
			orderId: 'o1',
			title: 't',
			priceCents: 1,
			serviceFeeCents: 0,
			customerEmail: 'k@example.invalid',
			origin: 'http://x'
		}).catch((e) => e);
		expect(err).toBeInstanceOf(StripeCallError);
		expect(err.stripeMessage).toBe('Invalid API Key');
		expect(err.message).not.toContain('API Key');
	});

	it('lets other errors through unchanged', async () => {
		stripeClient.checkout.sessions.create.mockRejectedValue(new TypeError('bug'));
		await expect(
			createCheckoutSession({
				orderId: 'o1',
				title: 't',
				priceCents: 1,
				serviceFeeCents: 0,
				customerEmail: 'k@example.invalid',
				origin: 'http://x'
			})
		).rejects.toThrow(TypeError);
	});
});

describe('expireCheckoutSession', () => {
	it('fails quietly when the page is already closed', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stripeClient.checkout.sessions.expire.mockRejectedValue(stripeSdkError('already expired'));
		await expect(expireCheckoutSession('cs_1')).resolves.toBeUndefined();
	});
});

describe('refundPayment', () => {
	beforeEach(() => stripeClient.refunds.create.mockResolvedValue({ id: 're_1' }));
	const call = () => stripeClient.refunds.create.mock.calls[0];

	it('refunds in full with one key per payment, so a repeat never refunds twice', async () => {
		expect(await refundPayment('pi_1')).toBe('re_1');
		expect(call()).toEqual([
			{ payment_intent: 'pi_1', reason: 'requested_by_customer' },
			{ idempotencyKey: 'refund-pi_1' }
		]);
	});

	it('refunds a part with the amount in the key', async () => {
		await refundPayment('pi_1', 1999);
		expect(call()).toEqual([
			{ payment_intent: 'pi_1', reason: 'requested_by_customer', amount: 1999 },
			{ idempotencyKey: 'refund-pi_1-1999' }
		]);
	});

	it('uses the given key and metadata (one refund per dispute)', async () => {
		await refundPayment('pi_1', 500, 'dispute-refund-d1', { dispute_id: 'd1' });
		expect(call()).toEqual([
			{
				payment_intent: 'pi_1',
				reason: 'requested_by_customer',
				amount: 500,
				metadata: { dispute_id: 'd1' }
			},
			{ idempotencyKey: 'dispute-refund-d1' }
		]);
	});

	it('treats 0 cents as a full refund (callers must not pass 0)', async () => {
		// Characterisation: disputes.ts checks refundCents > 0 before calling.
		await refundPayment('pi_1', 0);
		expect(call()[0]).not.toHaveProperty('amount');
		expect(call()[1]).toEqual({ idempotencyKey: 'refund-pi_1' });
	});
});

describe('transferPayout', () => {
	const opts = { orderId: 'o1', paymentIntentId: 'pi_1', amountCents: 4850, destination: 'acct_1' };
	beforeEach(() => stripeClient.transfers.create.mockResolvedValue({ id: 'tr_1' }));

	it.each([
		['a charge id', 'ch_1', 'ch_1'],
		['an expanded charge', { id: 'ch_2' }, 'ch_2']
	])('ties the transfer to the customer’s charge (%s)', async (_, latestCharge, expected) => {
		stripeClient.paymentIntents.retrieve.mockResolvedValue({ latest_charge: latestCharge });
		expect(await transferPayout(opts)).toBe('tr_1');
		expect(stripeClient.transfers.create).toHaveBeenCalledWith(
			{
				amount: 4850,
				currency: 'eur',
				destination: 'acct_1',
				transfer_group: 'order_o1',
				metadata: { order_id: 'o1' },
				source_transaction: expected
			},
			{ idempotencyKey: 'transfer-o1' }
		);
	});

	it('works without a charge, and takes a fresh key for a retry', async () => {
		stripeClient.paymentIntents.retrieve.mockResolvedValue({ latest_charge: null });
		await transferPayout({ ...opts, idempotencyKey: 'transfer-o1-2' });
		const [params, options] = stripeClient.transfers.create.mock.calls[0];
		expect(params).not.toHaveProperty('source_transaction');
		expect(options).toEqual({ idempotencyKey: 'transfer-o1-2' });
	});
});

describe('finding what already reached Stripe', () => {
	it('finds the order’s transfer, but not a reversed one', async () => {
		stripeClient.transfers.list.mockResolvedValue({
			data: [
				{ id: 'tr_rev', reversed: true },
				{ id: 'tr_ok', reversed: false }
			]
		});
		expect((await findOrderTransfer('o1'))?.id).toBe('tr_ok');
		expect(stripeClient.transfers.list).toHaveBeenCalledWith({
			transfer_group: 'order_o1',
			limit: 10
		});
		stripeClient.transfers.list.mockResolvedValue({ data: [{ id: 'tr_rev', reversed: true }] });
		expect(await findOrderTransfer('o1')).toBeNull();
	});

	it('finds the dispute’s refund, but not a failed one or another dispute’s', async () => {
		stripeClient.refunds.list.mockResolvedValue({
			data: [
				{ id: 're_failed', status: 'failed', metadata: { dispute_id: 'd1' } },
				{ id: 're_other', status: 'succeeded', metadata: { dispute_id: 'd2' } },
				{ id: 're_plain', status: 'succeeded', metadata: {} },
				{ id: 're_ok', status: 'pending', metadata: { dispute_id: 'd1' } }
			]
		});
		expect((await findDisputeRefund('pi_1', 'd1'))?.id).toBe('re_ok');
		expect(await findDisputeRefund('pi_1', 'd3')).toBeNull();
	});
});
