import { execFileSync } from 'node:child_process';
import postgres from 'postgres';
import { ADMIN_DATABASE_URL, assertLocalDatabase, E2E_DATABASE_URL, E2E_DB_NAME } from './env.ts';

/** A fresh, migrated (and thereby seeded: categories, PLZ) database for every run. */
export default async function globalSetup() {
	assertLocalDatabase(ADMIN_DATABASE_URL);
	const admin = postgres(ADMIN_DATABASE_URL, { onnotice: () => {}, max: 1 });
	try {
		await admin.unsafe(`drop database if exists ${E2E_DB_NAME} with (force)`);
		await admin.unsafe(`create database ${E2E_DB_NAME}`);
	} finally {
		await admin.end();
	}
	execFileSync(process.execPath, ['./node_modules/drizzle-kit/bin.cjs', 'migrate'], {
		env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL },
		stdio: 'inherit'
	});
}
