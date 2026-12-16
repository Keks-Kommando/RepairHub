import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { isTestRequest } from './test-data.ts';

const toSql = () => new PgDialect().sqlToQuery(isTestRequest()).sql.replace(/\s+/g, ' ');

describe('isTestRequest', () => {
	it('counts generator-marked requests', () => {
		expect(toSql()).toContain('"repair_request"."is_test" or');
	});

	it('counts requests created by a test account', () => {
		expect(toSql()).toContain(
			'exists ( select 1 from "user" test_customer where test_customer.id = "repair_request"."customer_id" and test_customer.is_test )'
		);
	});
});
