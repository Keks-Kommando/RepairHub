import { describe, expect, it } from 'vitest';
import { canQuoteOnRequest, canViewRequest, type VisibilityFacts } from './request-visibility.ts';

const publicRequest: VisibilityFacts = {
	customerId: 'customer',
	visibility: 'public',
	targetRepairerId: null,
	hiddenAt: null
};
const directRequest: VisibilityFacts = {
	...publicRequest,
	visibility: 'direct',
	targetRepairerId: 'target'
};
const hidden = new Date('2026-12-01');

describe('canViewRequest', () => {
	it('shows public requests to everyone, logged in or not', () => {
		expect(canViewRequest(publicRequest, null)).toBe(true);
		expect(canViewRequest(publicRequest, { id: 'someone' })).toBe(true);
	});

	it('shows a direct request only to its owner, its target repairer and admins', () => {
		expect(canViewRequest(directRequest, { id: 'customer' })).toBe(true);
		expect(canViewRequest(directRequest, { id: 'target' })).toBe(true);
		expect(canViewRequest(directRequest, { id: 'admin', isAdmin: true })).toBe(true);
		expect(canViewRequest(directRequest, { id: 'other-repairer' })).toBe(false);
		expect(canViewRequest(directRequest, null)).toBe(false);
	});

	it('shows a direct request whose target account is gone only to the owner and admins', () => {
		const orphaned = { ...directRequest, targetRepairerId: null };
		expect(canViewRequest(orphaned, { id: 'customer' })).toBe(true);
		expect(canViewRequest(orphaned, { id: 'admin', isAdmin: true })).toBe(true);
		expect(canViewRequest(orphaned, { id: 'target' })).toBe(false);
	});

	it('hides a hidden request from everyone but the owner and admins', () => {
		expect(canViewRequest({ ...publicRequest, hiddenAt: hidden }, { id: 'someone' })).toBe(false);
		expect(canViewRequest({ ...directRequest, hiddenAt: hidden }, { id: 'target' })).toBe(false);
		expect(canViewRequest({ ...directRequest, hiddenAt: hidden }, { id: 'customer' })).toBe(true);
	});
});

describe('canQuoteOnRequest', () => {
	it('lets any other repairer quote on a public request', () => {
		expect(canQuoteOnRequest(publicRequest, 'anyone')).toBe(true);
	});

	it('lets only the target repairer quote on a direct request', () => {
		expect(canQuoteOnRequest(directRequest, 'target')).toBe(true);
		expect(canQuoteOnRequest(directRequest, 'other-repairer')).toBe(false);
		expect(canQuoteOnRequest({ ...directRequest, targetRepairerId: null }, 'target')).toBe(false);
	});

	it('never lets the owner quote, and nobody on a hidden request', () => {
		expect(canQuoteOnRequest(publicRequest, 'customer')).toBe(false);
		expect(canQuoteOnRequest({ ...publicRequest, hiddenAt: hidden }, 'anyone')).toBe(false);
		expect(canQuoteOnRequest({ ...directRequest, hiddenAt: hidden }, 'target')).toBe(false);
	});
});
