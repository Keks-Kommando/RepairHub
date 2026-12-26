// Stand-in for the `stripe` npm package, for tests of the modules that call the Stripe SDK directly
// (payments.ts, payouts.ts). Use with `vi.mock('stripe', () => import('…/fake-stripe-sdk.ts'))`.
// Every SDK method the app uses is a vi.fn on one shared client; tests set what they return.
// The error classes are Stripe's real ones, so callStripe's error handling is the real one too.
import { vi } from 'vitest';

const actual = (await vi.importActual<typeof import('stripe')>('stripe')).default;

export const stripeClient = {
	checkout: {
		sessions: { create: vi.fn(), retrieve: vi.fn(), expire: vi.fn() }
	},
	refunds: { create: vi.fn(), list: vi.fn() },
	transfers: { create: vi.fn(), list: vi.fn() },
	paymentIntents: { retrieve: vi.fn() },
	accounts: { createLoginLink: vi.fn() },
	v2: {
		core: {
			accounts: { create: vi.fn(), retrieve: vi.fn() },
			accountLinks: { create: vi.fn() }
		}
	}
};

/** Clears every SDK fn's calls and return values. */
export function resetStripeClient() {
	const walk = (o: object) => {
		for (const v of Object.values(o)) {
			if (vi.isMockFunction(v)) v.mockReset();
			else if (v && typeof v === 'object') walk(v);
		}
	};
	walk(stripeClient);
}

/** An error as the SDK throws it (e.g. invalid key, card declined, Stripe down). */
export function stripeSdkError(message = 'Fake Stripe failure') {
	return new actual.errors.StripeAPIError({ message, type: 'api_error' });
}

class FakeStripe {
	static errors = actual.errors;
	constructor() {
		return stripeClient as unknown as FakeStripe;
	}
}

export default FakeStripe;
