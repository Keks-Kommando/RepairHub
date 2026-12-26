// One-off: thumbnails and pixel sizes for photos from before they were stored (perf follow-ups).
// Every request_image / listing_image without a thumbnail gets one (`…_thumb.<ext>`, 384 px, next
// to the original), every request_image / listing_image / message_image without a size gets it
// from the original. Chat images (message_image, private bucket) only get their size.
//
//   pnpm photos:backfill            dry run: counts only
//   pnpm photos:backfill --apply    do it
//
// Options: --batch=50 (rows per query), --concurrency=4, --limit=N (stop after N photos per
// table, for a first small run). Resumable: stop it any time and start it again.
//
// Reads DATABASE_URL, SUPABASE_URL, SUPABASE_SECRET_KEY, STORAGE_BUCKET and CHAT_BUCKET from the environment
// only (not from .env), so the target is always chosen on purpose. Anything but a local database
// also needs --yes.
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from '../src/lib/server/db/schema.ts';
import { backfillPhotos, type BackfillDeps } from '../src/lib/server/photo-backfill.ts';

const argv = process.argv.slice(2);
const args = new Set(argv);
const env = process.env;
const fail = (text: string): never => {
	console.error(text);
	process.exit(1);
};
const numberArg = (name: string) => {
	const raw = argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
	if (raw === undefined) return undefined;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1) fail(`--${name} needs a whole number above 0.`);
	return n;
};
const known = ['--apply', '--yes'];
const unknown = argv.filter((a) => !known.includes(a) && !/^--(batch|concurrency|limit)=/.test(a));
if (unknown.length) fail(`Unknown option: ${unknown.join(' ')}`);

const databaseUrl = env.DATABASE_URL ?? fail('DATABASE_URL is not set.');
const target = new URL(databaseUrl);
const where = `${target.hostname}${target.pathname}`;
const local = ['localhost', '127.0.0.1', '::1'].includes(target.hostname);
if (target.pathname === '/repairhub_e2e') fail('repairhub_e2e belongs to the E2E tests.');
if (!local && !args.has('--yes')) {
	fail(`${where} is not a local database. Add --yes if you really mean it.`);
}
const apply = args.has('--apply');

const supabaseUrl = env.SUPABASE_URL ?? fail('SUPABASE_URL is not set (photos are in storage).');
const secretKey = env.SUPABASE_SECRET_KEY ?? fail('SUPABASE_SECRET_KEY is not set.');
const bucket = env.STORAGE_BUCKET || 'request-photos';
// Private bucket (chat images): read with the secret key like the app does (src/lib/server/storage.ts).
const chatBucket = env.CHAT_BUCKET || 'chat-images';
const buckets = { photos: bucket, chat: chatBucket } as const;

// The same Storage REST API as src/lib/server/storage.ts.
const base = `${supabaseUrl}/storage/v1`;
const headers = { apikey: secretKey, Authorization: `Bearer ${secretKey}` };
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

const deps: BackfillDeps = {
	download: async (path, which) => {
		const res = await fetch(`${base}/object/authenticated/${buckets[which]}/${encodePath(path)}`, {
			headers
		});
		// Supabase answers a missing object with 400 or 404, depending on the version.
		if (res.status === 404 || res.status === 400) return null;
		if (!res.ok) throw new Error(`download ${res.status}`);
		return new Uint8Array(await res.arrayBuffer());
	},
	upload: async (path, bytes, contentType) => {
		const res = await fetch(`${base}/object/${bucket}/${encodePath(path)}`, {
			method: 'POST',
			headers: { ...headers, 'Content-Type': contentType, 'x-upsert': 'true' },
			body: bytes
		});
		if (!res.ok) throw new Error(`upload ${res.status}`);
	}
};

const client = postgres(databaseUrl, { prepare: false, max: 2, onnotice: () => {} });
const db = drizzle(client, { schema });
try {
	console.log(
		`${apply ? 'Backfill' : 'Dry run (add --apply to write)'}: ${where}, ` +
			`buckets ${bucket} and ${chatBucket} (chat)`
	);
	const r = await backfillPhotos(db, deps, {
		apply,
		batchSize: numberArg('batch'),
		concurrency: numberArg('concurrency'),
		limit: numberArg('limit'),
		log: (line) => console.log(line)
	});
	if (apply) {
		for (const [name, c] of [
			['request_image', r.requestImages],
			['listing_image', r.listingImages],
			['message_image', r.messageImages]
		] as const) {
			console.log(
				`${name}: ${c.done} done (${c.thumbsMade} thumbnails, ${c.sizesSet} sizes), ` +
					`${c.missing} missing in storage, ${c.failed} failed`
			);
		}
		const failed = r.requestImages.failed + r.listingImages.failed + r.messageImages.failed;
		if (failed) process.exitCode = 1;
	}
} finally {
	await client.end();
}
