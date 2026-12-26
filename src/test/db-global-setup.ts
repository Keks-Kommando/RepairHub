// Vitest globalSetup for the `db` project: a fresh, migrated database on the local Postgres server
// for every run, like e2e/global-setup.ts. Never touches the database in .env.
import { execFileSync } from 'node:child_process';
import postgres from 'postgres';
import type { TestProject } from 'vitest/node';

/** Local Postgres server: the Docker one from compose.yaml, or the CI service. */
const server = process.env.UNIT_DB_SERVER ?? 'postgres://repairhub:repairhub@localhost:5432';
export const UNIT_DB_NAME = 'repairhub_unit_tests';

declare module 'vitest' {
	export interface ProvidedContext {
		/** Connection string of the test database, or '' when no local server is running. */
		unitDbUrl: string;
	}
}

export default async function setup(project: TestProject) {
	const host = new URL(server).hostname;
	if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
		throw new Error(`DB unit tests only run against a local database, not ${host}`);
	}
	const admin = postgres(`${server}/postgres`, { onnotice: () => {}, max: 1, connect_timeout: 3 });
	try {
		await admin`select 1`;
	} catch (e) {
		await admin.end().catch(() => {});
		// In CI a missing database is a broken setup, not something to skip.
		if (process.env.CI) throw e;
		console.warn(
			'\n⚠ No local Postgres on %s: DB unit tests (*.db.spec.ts) are SKIPPED. Start it with `pnpm db:start`.\n',
			host
		);
		project.provide('unitDbUrl', '');
		return;
	}
	try {
		await admin.unsafe(`drop database if exists ${UNIT_DB_NAME} with (force)`);
		await admin.unsafe(`create database ${UNIT_DB_NAME}`);
	} finally {
		await admin.end();
	}
	const url = `${server}/${UNIT_DB_NAME}`;
	execFileSync(process.execPath, ['./node_modules/drizzle-kit/bin.cjs', 'migrate'], {
		env: { ...process.env, DATABASE_URL: url },
		stdio: ['ignore', 'ignore', 'inherit']
	});
	project.provide('unitDbUrl', url);
}
