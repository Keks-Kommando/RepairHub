// Demo data for the presentation (#61) from the command line, the same as the super admin button
// under Admin → Testdaten.
//
//   pnpm seed:demo           create the demo data (replaces an earlier set)
//   pnpm seed:demo --wipe    remove the demo data and its photos
//
// Reads DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STORAGE_BUCKET and CHAT_BUCKET from the
// environment only (not from .env), so the target is always chosen on purpose. Anything but a
// local database also needs --yes.
import { readFile } from 'node:fs/promises';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/server/db/schema.ts';
import { withThumbPaths } from '../src/lib/photo-paths.ts';
import { seedDemoData, wipeDemoData, type DemoDeps } from '../src/lib/server/demo-data/seed.ts';

const args = new Set(process.argv.slice(2));
const env = process.env;
const fail = (text: string): never => {
	console.error(text);
	process.exit(1);
};

const databaseUrl = env.DATABASE_URL ?? fail('DATABASE_URL is not set.');
const target = new URL(databaseUrl);
const where = `${target.hostname}${target.pathname}`;
const local = ['localhost', '127.0.0.1', '::1'].includes(target.hostname);
if (!local && !args.has('--yes')) {
	fail(`${where} is not a local database. Add --yes if you really mean it.`);
}
if (target.pathname === '/repairhub_e2e') fail('repairhub_e2e belongs to the E2E tests.');

const supabaseUrl = env.SUPABASE_URL ?? fail('SUPABASE_URL is not set (photos need storage).');
const secretKey = env.SUPABASE_SECRET_KEY ?? fail('SUPABASE_SECRET_KEY is not set.');
const photoBucket = env.STORAGE_BUCKET || 'request-photos';
const chatBucket = env.CHAT_BUCKET || 'chat-images';

// The same Storage REST calls as src/lib/server/storage.ts.
const base = `${supabaseUrl}/storage/v1`;
const headers = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

async function remove(bucket: string, paths: string[]) {
	if (!paths.length) return;
	const res = await fetch(`${base}/object/${bucket}`, {
		method: 'DELETE',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ prefixes: paths })
	});
	if (!res.ok) console.error('Storage delete failed', res.status, await res.text());
}

const deps: DemoDeps = {
	loadImage: async (name) =>
		new Uint8Array(await readFile(new URL(`../static/demo/${name}.webp`, import.meta.url))),
	uploadPhoto: async (path, bytes) => {
		const signed = await fetch(`${base}/object/upload/sign/${photoBucket}/${encodePath(path)}`, {
			method: 'POST',
			headers
		});
		if (!signed.ok) throw new Error(`Storage sign failed: ${signed.status} ${await signed.text()}`);
		const { url } = (await signed.json()) as { url: string };
		const res = await fetch(`${base}${url}`, {
			method: 'PUT',
			headers: { 'Content-Type': 'image/webp' },
			body: bytes
		});
		if (!res.ok) throw new Error(`Storage upload failed: ${res.status} ${await res.text()}`);
	},
	deletePhotos: (paths) => remove(photoBucket, withThumbPaths(paths)),
	deleteChatImages: (paths) => remove(chatBucket, paths)
};

const client = postgres(databaseUrl, { prepare: false, max: 1, onnotice: () => {} });
const db = drizzle(client, { schema });
try {
	if (args.has('--wipe')) {
		const r = await wipeDemoData(db, deps);
		console.log(`Demo data removed from ${where}: ${r.users} accounts, ${r.files} files.`);
	} else {
		const c = await seedDemoData(db, deps);
		console.log(
			`Demo data created in ${where}: ${c.users} accounts, ${c.requests} requests, ` +
				`${c.quotes} quotes, ${c.orders} orders, ${c.listings} listings, ${c.photos} photos, ` +
				`${c.messages} messages, ${c.reviews} reviews.`
		);
	}
} finally {
	await client.end();
}
