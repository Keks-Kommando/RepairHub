// The photo backfill (scripts/backfill-photos.ts) against a scratch database on the local Postgres
// (the Docker one from compose.yaml) with storage faked in memory. Skipped when no local server
// is running, e.g. in the CI unit test job.
import { execFileSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as schema from '#lib/server/db/schema.ts';
import { thumbPathOf } from '#lib/photo-paths.ts';
import { backfillPhotos, imageSize, makeThumb, type BackfillDeps } from './photo-backfill.ts';

const image = (width: number, height: number, format: 'webp' | 'jpeg') =>
	sharp({ create: { width, height, channels: 3, background: '#3a7' } })
		[format]()
		.toBuffer()
		.then((b) => new Uint8Array(b));

describe('makeThumb', () => {
	it('fits the long side into 384 px and keeps the format', async () => {
		const wide = await makeThumb(await image(800, 600, 'webp'), 'u/a.webp');
		expect([wide.width, wide.height, wide.contentType]).toEqual([800, 600, 'image/webp']);
		const meta = await sharp(wide.thumb).metadata();
		expect([meta.format, meta.width, meta.height]).toEqual(['webp', 384, 288]);

		const tall = await makeThumb(await image(600, 900, 'jpeg'), 'u/b.jpg');
		expect([tall.width, tall.height, tall.contentType]).toEqual([600, 900, 'image/jpeg']);
		const tallMeta = await sharp(tall.thumb).metadata();
		expect([tallMeta.format, tallMeta.width, tallMeta.height]).toEqual(['jpeg', 256, 384]);
	});

	it('never enlarges a small photo', async () => {
		const small = await makeThumb(await image(200, 100, 'webp'), 'u/c.webp');
		const meta = await sharp(small.thumb).metadata();
		expect([meta.width, meta.height]).toEqual([200, 100]);
	});

	it('reads the size alone, e.g. for chat images', async () => {
		expect(await imageSize(await image(321, 123, 'jpeg'))).toEqual({ width: 321, height: 123 });
		await expect(imageSize(new Uint8Array(Buffer.from('no image')))).rejects.toThrow();
	});

	it('rejects a file that is no image', async () => {
		await expect(makeThumb(new Uint8Array(Buffer.from('no image')), 'u/d.webp')).rejects.toThrow();
	});
});

const server = process.env.E2E_DB_SERVER ?? 'postgres://repairhub:repairhub@localhost:5432';
const DB_NAME = 'repairhub_backfill';

async function serverReachable() {
	const probe = postgres(`${server}/postgres`, { max: 1, connect_timeout: 2, onnotice: () => {} });
	try {
		await probe`select 1`;
		return true;
	} catch {
		return false;
	} finally {
		await probe.end({ timeout: 1 });
	}
}

const hasDb = await serverReachable();

describe.skipIf(!hasDb)('photo backfill in the database', () => {
	const client = postgres(`${server}/${DB_NAME}`, { max: 2, onnotice: () => {} });
	const db = drizzle(client, { schema });

	// Fake storage: the photo bucket's and the chat bucket's files by path; uploads (photo bucket
	// only) and downloads counted.
	const storage = new Map<string, { bytes: Uint8Array; type: string }>();
	const chatStorage = new Map<string, Uint8Array>();
	let uploads: string[] = [];
	let downloads = 0;
	const deps: BackfillDeps = {
		download: async (path, bucket) => {
			downloads++;
			return (bucket === 'chat' ? chatStorage.get(path) : storage.get(path)?.bytes) ?? null;
		},
		upload: async (path, bytes, type) => {
			uploads.push(path);
			storage.set(path, { bytes, type });
		}
	};
	const put = (path: string, bytes: Uint8Array) => storage.set(path, { bytes, type: '' });

	const P = {
		plain: 'u1/00000000-0000-4000-8000-000000000001.webp', // no thumb, no size
		jpeg: 'u1/00000000-0000-4000-8000-000000000002.jpg', // no thumb, no size, JPEG (Safari)
		thumbOnly: 'u1/00000000-0000-4000-8000-000000000003.webp', // thumb, no size
		sizeOnly: 'u1/00000000-0000-4000-8000-000000000004.webp', // size stored, no thumb
		complete: 'u1/00000000-0000-4000-8000-000000000005.webp', // nothing to do
		missing: 'u1/00000000-0000-4000-8000-000000000006.webp', // not in storage
		broken: 'u1/00000000-0000-4000-8000-000000000007.webp', // not an image
		listing: 'u1/00000000-0000-4000-8000-000000000011.webp', // listing, no thumb, no size
		listingThumb: 'u1/00000000-0000-4000-8000-000000000012.webp', // listing, thumb, no size
		listingDone: 'u1/00000000-0000-4000-8000-000000000013.webp', // listing, nothing to do
		chat: 'c1/u1/00000000-0000-4000-8000-000000000021.webp', // chat image, no size
		chatJpeg: 'c1/u1/00000000-0000-4000-8000-000000000022.jpg', // chat image, no size, JPEG
		chatSized: 'c1/u1/00000000-0000-4000-8000-000000000023.webp', // chat image, size stored
		chatElsewhere: 'c1/u1/00000000-0000-4000-8000-000000000024.webp' // only in the photo bucket
	};

	const snapshot = async () => {
		const rows = await db.execute<{ path: string; has_thumb: boolean; w: number; h: number }>(
			sql`select storage_path as path, has_thumb, width as w, height as h from request_image
				union all select storage_path, has_thumb, width, height from listing_image
				union all select storage_path, null, width, height from message_image
				order by path`
		);
		return Object.fromEntries(rows.map((r) => [r.path, [r.has_thumb, r.w, r.h]]));
	};

	beforeAll(async () => {
		const admin = postgres(`${server}/postgres`, { max: 1, onnotice: () => {} });
		try {
			await admin.unsafe(`drop database if exists ${DB_NAME} with (force)`);
			await admin.unsafe(`create database ${DB_NAME}`);
		} finally {
			await admin.end();
		}
		execFileSync(process.execPath, ['./node_modules/drizzle-kit/bin.cjs', 'migrate'], {
			env: { ...process.env, DATABASE_URL: `${server}/${DB_NAME}` },
			stdio: 'ignore'
		});
	}, 120_000);

	beforeEach(async () => {
		await db.execute(sql`truncate "user" cascade`);
		storage.clear();
		chatStorage.clear();
		uploads = [];
		downloads = 0;

		const [cat] = await db.select({ id: schema.category.id }).from(schema.category).limit(1);
		await db
			.insert(schema.user)
			.values({ id: 'u1', name: 'Kunde', email: 'k@example.invalid', plz: '83278' });
		const [req] = await db
			.insert(schema.repairRequest)
			.values({
				customerId: 'u1',
				categoryId: cat.id,
				title: 'Anfrage',
				description: 'Mit Fotos',
				handoverModes: ['shipping'],
				plz: '83278',
				city: 'Traunstein',
				expiresAt: new Date(Date.now() + 86_400_000)
			})
			.returning({ id: schema.repairRequest.id });
		const rows = [
			{ storagePath: P.plain },
			{ storagePath: P.jpeg },
			{ storagePath: P.thumbOnly, hasThumb: true },
			{ storagePath: P.sizeOnly, width: 111, height: 222 },
			{ storagePath: P.complete, hasThumb: true, width: 800, height: 600 },
			{ storagePath: P.missing },
			{ storagePath: P.broken }
		];
		await db
			.insert(schema.requestImage)
			.values(rows.map((r, i) => ({ ...r, requestId: req.id, sortOrder: i })));
		const [listing] = await db
			.insert(schema.serviceListing)
			.values({
				repairerId: 'u1',
				categoryId: cat.id,
				title: 'Angebot',
				description: 'Mit Fotos',
				handoverModes: ['shipping']
			})
			.returning({ id: schema.serviceListing.id });
		await db.insert(schema.listingImage).values([
			{ listingId: listing.id, storagePath: P.listing },
			{ listingId: listing.id, storagePath: P.listingThumb, hasThumb: true },
			{ listingId: listing.id, storagePath: P.listingDone, hasThumb: true, width: 10, height: 20 }
		]);
		await db
			.insert(schema.user)
			.values({ id: 'u2', name: 'Reparateur', email: 'r@example.invalid', plz: '83278' });
		const [conv] = await db
			.insert(schema.conversation)
			.values({ requestId: req.id, customerId: 'u1', repairerId: 'u2' })
			.returning({ id: schema.conversation.id });
		const [msg] = await db
			.insert(schema.message)
			.values({ conversationId: conv.id, senderId: 'u1', body: 'Foto' })
			.returning({ id: schema.message.id });
		await db.insert(schema.messageImage).values([
			{ messageId: msg.id, storagePath: P.chat },
			{ messageId: msg.id, storagePath: P.chatJpeg },
			{ messageId: msg.id, storagePath: P.chatSized, width: 30, height: 40 },
			{ messageId: msg.id, storagePath: P.chatElsewhere }
		]);

		put(P.plain, await image(800, 600, 'webp'));
		put(P.jpeg, await image(600, 900, 'jpeg'));
		put(P.thumbOnly, await image(640, 480, 'webp'));
		put(P.sizeOnly, await image(1000, 500, 'webp'));
		put(P.complete, await image(800, 600, 'webp'));
		put(P.broken, new Uint8Array(Buffer.from('not an image')));
		put(P.listing, await image(1200, 800, 'webp'));
		put(P.listingThumb, await image(900, 600, 'webp'));
		put(P.listingDone, await image(1200, 800, 'webp'));
		chatStorage.set(P.chat, await image(640, 480, 'webp'));
		chatStorage.set(P.chatJpeg, await image(480, 640, 'jpeg'));
		chatStorage.set(P.chatSized, await image(640, 480, 'webp'));
		// In the wrong bucket: chat images are only ever read from the chat bucket.
		put(P.chatElsewhere, await image(640, 480, 'webp'));
	});

	afterAll(async () => {
		await client.end();
		const admin = postgres(`${server}/postgres`, { max: 1, onnotice: () => {} });
		try {
			await admin.unsafe(`drop database if exists ${DB_NAME} with (force)`);
		} finally {
			await admin.end();
		}
	});

	it('dry run only counts: no storage call, no database change', async () => {
		const before = await snapshot();
		const r = await backfillPhotos(db, deps, { apply: false });
		expect(r.requestImages).toMatchObject({ pending: 6, needThumb: 5, needSize: 5, done: 0 });
		expect(r.listingImages).toMatchObject({ pending: 2, needThumb: 1, needSize: 2, done: 0 });
		expect(r.messageImages).toMatchObject({ pending: 3, needThumb: 0, needSize: 3, done: 0 });
		expect(downloads).toBe(0);
		expect(uploads).toEqual([]);
		expect(await snapshot()).toEqual(before);
	});

	it('apply makes thumbnails and sizes, keeps stored sizes, skips missing and broken files', async () => {
		const lines: string[] = [];
		const r = await backfillPhotos(db, deps, {
			apply: true,
			batchSize: 2,
			log: (l) => lines.push(l)
		});
		expect(r.requestImages).toMatchObject({
			pending: 6,
			done: 4,
			thumbsMade: 3,
			sizesSet: 3,
			missing: 1,
			failed: 1
		});
		expect(r.listingImages).toMatchObject({
			pending: 2,
			done: 2,
			thumbsMade: 1,
			sizesSet: 2,
			failed: 0
		});
		expect(r.messageImages).toMatchObject({
			pending: 3,
			done: 2,
			thumbsMade: 0,
			sizesSet: 2,
			missing: 1,
			failed: 0
		});

		expect(await snapshot()).toEqual({
			[P.plain]: [true, 800, 600],
			[P.jpeg]: [true, 600, 900],
			[P.thumbOnly]: [true, 640, 480],
			[P.sizeOnly]: [true, 111, 222], // a stored size is never overwritten
			[P.complete]: [true, 800, 600],
			[P.missing]: [false, null, null],
			[P.broken]: [false, null, null],
			[P.listing]: [true, 1200, 800],
			[P.listingThumb]: [true, 900, 600],
			[P.listingDone]: [true, 10, 20],
			[P.chat]: [null, 640, 480],
			[P.chatJpeg]: [null, 480, 640],
			[P.chatSized]: [null, 30, 40],
			[P.chatElsewhere]: [null, null, null]
		});

		// Thumbnails only where none was: next to the original, in its format. None for chat.
		expect(uploads.sort()).toEqual(
			[P.plain, P.jpeg, P.sizeOnly, P.listing].map(thumbPathOf).sort()
		);
		expect(storage.get(thumbPathOf(P.jpeg))?.type).toBe('image/jpeg');
		const meta = await sharp(storage.get(thumbPathOf(P.listing))!.bytes).metadata();
		expect([meta.format, meta.width, meta.height]).toEqual(['webp', 384, 256]);

		expect(lines.some((l) => l.includes(`missing in storage: ${P.missing}`))).toBe(true);
		expect(lines.some((l) => l.includes(`failed: ${P.broken}`))).toBe(true);
	});

	it('is idempotent: a second run only retries what is still missing', async () => {
		await backfillPhotos(db, deps, { apply: true });
		const after = await snapshot();
		uploads = [];
		downloads = 0;

		const again = await backfillPhotos(db, deps, { apply: true });
		expect(again.requestImages).toMatchObject({ pending: 2, done: 0, missing: 1, failed: 1 });
		expect(again.listingImages).toMatchObject({ pending: 0, done: 0 });
		expect(again.messageImages).toMatchObject({ pending: 1, done: 0, missing: 1 });
		expect(downloads).toBe(3);
		expect(uploads).toEqual([]);
		expect(await snapshot()).toEqual(after);
	});

	it('resumes: --limit runs pick up where the last one stopped', async () => {
		const first = await backfillPhotos(db, deps, { apply: true, limit: 2 });
		expect(
			first.requestImages.done + first.requestImages.missing + first.requestImages.failed
		).toBe(2);
		expect(first.listingImages.done).toBe(2);
		expect(first.messageImages.done + first.messageImages.missing).toBe(2);

		const rest = await backfillPhotos(db, deps, { apply: true });
		expect(rest.requestImages.pending).toBe(6 - first.requestImages.done);
		const total = first.requestImages.done + rest.requestImages.done;
		expect(total).toBe(4);
		expect((await snapshot())[P.plain]).toEqual([true, 800, 600]);
		expect(first.messageImages.done + rest.messageImages.done).toBe(2);
	});

	it('a thumbnail from a run that died before its row update is simply made again', async () => {
		put(thumbPathOf(P.plain), new Uint8Array(Buffer.from('stale')));
		await backfillPhotos(db, deps, { apply: true });
		const meta = await sharp(storage.get(thumbPathOf(P.plain))!.bytes).metadata();
		expect(meta.format).toBe('webp');
	});
});
