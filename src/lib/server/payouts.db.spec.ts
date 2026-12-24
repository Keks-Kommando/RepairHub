import { beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { repairerProfile } from '#lib/server/db/schema.ts';
import {
	canSendQuotes,
	dashboardLink,
	getPayoutAccount,
	getPayoutStatus,
	repairerForAccount,
	startOnboarding,
	statusFromAccount,
	syncAccount
} from '#lib/server/payouts.ts';
import type { Stripe } from '#lib/server/stripe.ts';
import { resetStripeClient, stripeClient, stripeSdkError } from '../../test/fake-stripe-sdk.ts';
import { createRepairer, createUser, describeDb, resetDb } from '../../test/db.ts';

vi.mock('stripe', () => import('../../test/fake-stripe-sdk.ts'));

beforeEach(async () => {
	await resetDb();
	resetStripeClient();
});

/** An Accounts v2 object with the given transfer capability status. */
const account = (id: string, status?: string) =>
	({
		id,
		configuration: status
			? { recipient: { capabilities: { stripe_balance: { stripe_transfers: { status } } } } }
			: null
	}) as unknown as Stripe.V2.Core.Account;

const profileOf = async (userId: string) =>
	(await db.select().from(repairerProfile).where(eq(repairerProfile.userId, userId)))[0];

it.each([
	['active', 'active'],
	['pending', 'pending'],
	// Missing information, the state of every new account: still pending for us.
	['restricted', 'pending'],
	['rejected', 'restricted'],
	['unsupported', 'restricted'],
	[undefined, 'pending']
])('maps Stripe’s transfer capability %s to %s', (stripeStatus, ours) => {
	expect(statusFromAccount(account('acct_1', stripeStatus))).toBe(ours);
});

describeDb('startOnboarding', () => {
	const origin = 'https://repairhub.test';

	function stripeAnswers() {
		stripeClient.v2.core.accounts.create.mockImplementation(async () =>
			account('acct_new', 'restricted')
		);
		stripeClient.v2.core.accountLinks.create.mockResolvedValue({ url: 'https://connect.test/x' });
	}

	it('creates one account per user and links to Stripe’s onboarding', async () => {
		stripeAnswers();
		const u = await createUser();
		expect(await startOnboarding(u, origin)).toBe('https://connect.test/x');
		expect(await profileOf(u.id)).toMatchObject({
			stripeAccountId: 'acct_new',
			stripeStatus: 'pending'
		});
		const [params, options] = stripeClient.v2.core.accounts.create.mock.calls[0];
		expect(params).toMatchObject({
			contact_email: u.email,
			identity: { country: 'DE', entity_type: 'individual' },
			defaults: {
				responsibilities: { fees_collector: 'application', losses_collector: 'application' }
			},
			metadata: { userId: u.id }
		});
		expect(options).toEqual({ idempotencyKey: `connect-account-v2-${u.id}` });
		expect(stripeClient.v2.core.accountLinks.create).toHaveBeenCalledWith({
			account: 'acct_new',
			use_case: {
				type: 'account_onboarding',
				account_onboarding: {
					refresh_url: `${origin}/profil/auszahlungen?neu=1`,
					return_url: `${origin}/profil/auszahlungen?zurueck=1`
				}
			}
		});

		// Again (e.g. the link expired): same account, only a new link.
		await startOnboarding(u, origin);
		expect(stripeClient.v2.core.accounts.create).toHaveBeenCalledTimes(1);
		expect(stripeClient.v2.core.accountLinks.create).toHaveBeenCalledTimes(2);
	});

	it('creates only one account on a double click', async () => {
		stripeAnswers();
		const u = await createUser();
		await Promise.all([startOnboarding(u, origin), startOnboarding(u, origin)]);
		expect(stripeClient.v2.core.accounts.create).toHaveBeenCalledTimes(1);
		expect((await profileOf(u.id)).stripeAccountId).toBe('acct_new');
	});

	it('stores nothing when Stripe refuses to create the account', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		stripeClient.v2.core.accounts.create.mockRejectedValue(stripeSdkError());
		const u = await createUser();
		await expect(startOnboarding(u, origin)).rejects.toThrow('Stripe');
		// The whole transaction is rolled back, including the new profile row.
		expect(await profileOf(u.id)).toBeUndefined();
	});
});

describeDb('account status', () => {
	it('syncs the status of the account that the webhook names', async () => {
		const r = await createRepairer('pending');
		const other = await createRepairer('pending');
		stripeClient.v2.core.accounts.retrieve.mockResolvedValue(account('x', 'active'));
		expect(await syncAccount(`acct_fake_${r.id}`)).toBe('active');
		expect(await getPayoutStatus(r.id)).toBe('active');
		expect(await getPayoutStatus(other.id)).toBe('pending');
		expect(await repairerForAccount(`acct_fake_${r.id}`)).toBe(r.id);
		expect(await repairerForAccount('acct_unknown')).toBeNull();
	});

	it('asks Stripe while onboarding is not done, and not once it is active', async () => {
		const pending = await createRepairer('pending');
		stripeClient.v2.core.accounts.retrieve.mockResolvedValue(account('x', 'active'));
		expect(await getPayoutAccount(pending.id)).toEqual({ status: 'active', hasAccount: true });
		expect(stripeClient.v2.core.accounts.retrieve).toHaveBeenCalledTimes(1);

		expect(await getPayoutAccount(pending.id)).toEqual({ status: 'active', hasAccount: true });
		expect(stripeClient.v2.core.accounts.retrieve).toHaveBeenCalledTimes(1);
	});

	it('shows the stored status when Stripe is down', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const r = await createRepairer('pending');
		stripeClient.v2.core.accounts.retrieve.mockRejectedValue(stripeSdkError());
		expect(await getPayoutAccount(r.id)).toEqual({ status: 'pending', hasAccount: true });
	});

	it('knows users without a payout account', async () => {
		const plain = await createUser();
		const noAccount = await createRepairer('none');
		expect(await getPayoutStatus(plain.id)).toBe('none');
		expect(await getPayoutAccount(plain.id)).toEqual({ status: 'none', hasAccount: false });
		expect(await getPayoutAccount(noAccount.id)).toEqual({ status: 'none', hasAccount: false });
		expect(await dashboardLink(noAccount.id)).toBeNull();
		expect(stripeClient.accounts.createLoginLink).not.toHaveBeenCalled();
		// Not required in this environment (REQUIRE_PAYOUT_ACCOUNT is off).
		expect(await canSendQuotes(plain.id)).toBe(true);
	});

	it('opens the Express dashboard for the repairer’s own account', async () => {
		const r = await createRepairer('active');
		stripeClient.accounts.createLoginLink.mockResolvedValue({ url: 'https://express.test' });
		expect(await dashboardLink(r.id)).toBe('https://express.test');
		expect(stripeClient.accounts.createLoginLink).toHaveBeenCalledWith(`acct_fake_${r.id}`);
	});
});
