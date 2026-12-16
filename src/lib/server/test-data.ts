import { sql, type SQL } from 'drizzle-orm';
import { repairRequest, user } from '#lib/server/db/schema.ts';

/**
 * A request counts as test data if the generator marked it, or if a test account (`user.is_test`,
 * the admin test pool) created it. Hand-made flows on the preview use test-pool accounts, so
 * "Testanfragen löschen" removes them too, with everything hanging off the request: quotes,
 * chats, orders and reviews.
 */
export function isTestRequest(): SQL<boolean> {
	return sql<boolean>`(${repairRequest.isTest} or exists (
		select 1 from ${user} test_customer
		where test_customer.id = ${repairRequest.customerId} and test_customer.is_test
	))`;
}
