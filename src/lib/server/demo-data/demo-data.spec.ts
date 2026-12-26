import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { eq, like, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '#lib/server/db/schema.ts';
import { thumbPathOf } from '#lib/photo-paths.ts';
import { CUSTOMERS, DEMO_PHOTO_SIZE, LISTINGS, REPAIRERS, REQUESTS } from './content.ts';
import { seedDemoData, wipeDemoData, type DemoDeps } from './seed.ts';

const IMAGES = 'static/demo';

describe('demo content', () => {
	const people = [...CUSTOMERS, ...REPAIRERS];
	const repairer = (key: string) => REPAIRERS.find((r) => r.key === key);

	it('only uses pictures that exist, and they stay small', () => {
		const used = [
			...REQUESTS.flatMap((r) => r.photos),
			...LISTINGS.flatMap((l) => l.photos),
			...people.flatMap((p) => (p.avatar ? [p.avatar] : []))
		];
		for (const name of used) expect(existsSync(join(IMAGES, `${name}.webp`)), name).toBe(true);
		const size = (dir: string) =>
			readdirSync(dir).reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
		expect(size(IMAGES) + size(join(IMAGES, 'thumbs'))).toBeLessThan(2 * 1024 * 1024);
	});

	it('has a thumbnail for every photo', () => {
		const photos = [...REQUESTS.flatMap((r) => r.photos), ...LISTINGS.flatMap((l) => l.photos)];
		for (const name of photos) {
			expect(existsSync(join(IMAGES, 'thumbs', `${name}.webp`)), name).toBe(true);
		}
	});

	it('stores the real size of every request and listing photo', () => {
		// Lossy WebP ("VP8 " chunk): width and height are 14-bit fields at bytes 26 and 28.
		const sizeOf = (name: string) => {
			const bytes = readFileSync(join(IMAGES, `${name}.webp`));
			expect(bytes.toString('latin1', 12, 16), name).toBe('VP8 ');
			return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
		};
		for (const name of [
			...REQUESTS.flatMap((r) => r.photos),
			...LISTINGS.flatMap((l) => l.photos)
		]) {
			expect(sizeOf(name), name).toEqual(DEMO_PHOTO_SIZE);
		}
	});

	it('has unique keys', () => {
		for (const list of [people, LISTINGS, REQUESTS]) {
			const keys = list.map((x) => x.key);
			expect(new Set(keys).size).toBe(keys.length);
		}
	});

	it('only refers to people and listings that exist', () => {
		for (const r of REQUESTS) {
			expect(
				CUSTOMERS.some((c) => c.key === r.customer),
				r.key
			).toBe(true);
			for (const q of r.quotes) expect(repairer(q.repairer), r.key).toBeDefined();
			for (const key of Object.keys(r.chats ?? {})) {
				expect(
					r.quotes.some((q) => q.repairer === key),
					`${r.key}: chat without quote`
				).toBe(true);
			}
			if (r.order) expect(r.quotes[r.order.quote], r.key).toBeDefined();
			if (r.directFrom) {
				const listing = LISTINGS.find((l) => l.key === r.directFrom);
				expect(listing, r.key).toBeDefined();
				// A direct request only ever gets quotes from that listing's repairer.
				expect(r.quotes.every((q) => q.repairer === listing!.repairer)).toBe(true);
			}
		}
	});

	it('keeps listing modes within the repairer’s modes and prices plausible', () => {
		for (const l of LISTINGS) {
			const modes = repairer(l.repairer)!.modes;
			expect(
				l.modes.every((m) => modes.includes(m)),
				l.key
			).toBe(true);
			if (l.priceFromCents !== null) expect(l.priceFromCents).toBeGreaterThan(0);
		}
		for (const q of REQUESTS.flatMap((r) => r.quotes)) {
			expect(q.priceCents).toBeGreaterThanOrEqual(10_00);
			expect(q.priceCents).toBeLessThanOrEqual(500_00);
		}
	});

	it('covers every order state the presentation shows, with reviews from both sides', () => {
		const states = new Set(REQUESTS.flatMap((r) => (r.order ? [r.order.status] : [])));
		expect([...states].sort()).toEqual(
			['completed', 'disputed', 'in_progress', 'paid', 'repaired'].sort()
		);
		for (const r of REQUESTS) {
			if (r.order?.status === 'completed') expect(r.order.reviews, r.key).toBeDefined();
			if (r.order?.status === 'disputed') expect(r.order.dispute, r.key).toBeDefined();
		}
		expect(REQUESTS.filter((r) => !r.order && r.photos.length).length).toBeGreaterThan(5);
		expect(REQUESTS.some((r) => r.directFrom)).toBe(true);
	});
});

// ---------------------------------------------------------------------------
// Against a real database: a scratch database on the local Postgres (the Docker one from
// compose.yaml). Skipped when no local server is running, e.g. in the CI unit test job.

const server = process.env.E2E_DB_SERVER ?? 'postgres://repairhub:repairhub@localhost:5432';
const DB_NAME = 'repairhub_demo_test';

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

describe.skipIf(!hasDb)('demo data in the database', () => {
	const client = postgres(`${server}/${DB_NAME}`, { max: 2, onnotice: () => {} });
	const db = drizzle(client, { schema });
	// Photos by their own path; their thumbnails (`…_thumb.webp`) separately.
	const uploaded = new Set<string>();
	const thumbs = new Set<string>();
	const deleted: string[] = [];
	const deps: DemoDeps = {
		loadImage: async (name) => new Uint8Array(Buffer.from(`fake ${name}`)),
		uploadPhoto: async (path) => {
			(path.endsWith('_thumb.webp') ? thumbs : uploaded).add(path);
		},
		deletePhotos: async (paths) => {
			deleted.push(...paths);
		},
		deleteChatImages: async (paths) => {
			deleted.push(...paths);
		}
	};

	const countAll = async () => {
		const [row] = await db.execute<Record<string, string>>(sql`select
			(select count(*) from "user") as users,
			(select count(*) from repair_request) as requests,
			(select count(*) from request_image) as request_images,
			(select count(*) from quote) as quotes,
			(select count(*) from "order") as orders,
			(select count(*) from order_event) as events,
			(select count(*) from review) as reviews,
			(select count(*) from conversation) as conversations,
			(select count(*) from message) as messages,
			(select count(*) from service_listing) as listings,
			(select count(*) from listing_image) as listing_images,
			(select count(*) from user_avatar) as avatars,
			(select count(*) from dispute) as disputes`);
		return row;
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

		// A real user with a request, and an account of the older test pool: both must survive.
		const [cat] = await db.select({ id: schema.category.id }).from(schema.category).limit(1);
		await db.insert(schema.user).values([
			{ id: 'real-user', name: 'Echt', email: 'echt@example.invalid', plz: '83278' },
			{
				id: 'test-kunde-pool',
				name: 'Pool',
				email: 'pool@test.repairhub.invalid',
				isTest: true
			}
		]);
		await db.insert(schema.repairRequest).values({
			customerId: 'real-user',
			categoryId: cat.id,
			title: 'Echte Anfrage',
			description: 'Bleibt stehen',
			handoverModes: ['shipping'],
			plz: '83278',
			city: 'Traunstein',
			expiresAt: new Date(Date.now() + 86_400_000)
		});
	}, 120_000);

	afterAll(async () => {
		await client.end();
		const admin = postgres(`${server}/postgres`, { max: 1, onnotice: () => {} });
		try {
			await admin.unsafe(`drop database if exists ${DB_NAME} with (force)`);
		} finally {
			await admin.end();
		}
	});

	it('creates the demo data, all of it marked as test data', async () => {
		const counts = await seedDemoData(db, deps);
		expect(counts.requests).toBe(REQUESTS.length);
		expect(counts.listings).toBe(LISTINGS.length);
		expect(uploaded.size).toBe(counts.photos);
		expect([...thumbs].sort()).toEqual([...uploaded].map(thumbPathOf).sort());
		const withoutThumb = await db.execute(sql`select id from request_image where not has_thumb
			union all select id from listing_image where not has_thumb`);
		expect(withoutThumb).toHaveLength(0);

		const demoUsers = await db
			.select({ isTest: schema.user.isTest })
			.from(schema.user)
			.where(like(schema.user.id, 'demo-%'));
		expect(demoUsers).toHaveLength(CUSTOMERS.length + REPAIRERS.length);
		expect(demoUsers.every((u) => u.isTest)).toBe(true);

		const unmarked = await db.execute(sql`select r.id from repair_request r
			join "user" u on u.id = r.customer_id
			where u.id like 'demo-%' and not r.is_test`);
		expect(unmarked).toHaveLength(0);

		// Money invariants: commission + payout = price, 3 %; service fee on top.
		const orders = await db.select().from(schema.order);
		expect(orders).toHaveLength(REQUESTS.filter((r) => r.order).length);
		for (const o of orders) {
			expect(o.commissionCents + o.payoutCents).toBe(o.priceCents);
			expect(o.commissionCents).toBe(Math.round((o.priceCents * 300) / 10_000));
			// Customer service fee like a real order: 1,5 % (half up) + 0,25 €.
			expect(o.serviceFeeCents).toBe(Math.round((o.priceCents * 150) / 10_000) + 25);
			expect(o.stripePaymentIntentId).toBeNull();
		}

		// Every demo request has a location, so it shows on the map.
		const withoutLocation = await db.execute(
			sql`select id from repair_request where is_test and location is null`
		);
		expect(withoutLocation).toHaveLength(0);
	});

	it('is idempotent: a second run replaces the first instead of adding to it', async () => {
		const before = await countAll();
		const firstPhotos = new Set(uploaded);
		uploaded.clear();
		deleted.length = 0;

		await seedDemoData(db, deps);

		expect(await countAll()).toEqual(before);
		// The first run's photos were removed from storage, the new ones are in use.
		expect(new Set(deleted)).toEqual(firstPhotos);
		const inUse = await db.execute<{ path: string }>(sql`
			select storage_path as path from request_image
			union all select storage_path from listing_image`);
		expect(new Set(inUse.map((r) => r.path))).toEqual(uploaded);
	});

	it('wipes only the demo data and its files', async () => {
		deleted.length = 0;
		const result = await wipeDemoData(db, deps);
		expect(result.users).toBe(CUSTOMERS.length + REPAIRERS.length);
		expect(new Set(deleted)).toEqual(uploaded);

		const left = await countAll();
		expect(left).toMatchObject({
			users: '2',
			requests: '1',
			quotes: '0',
			orders: '0',
			reviews: '0',
			messages: '0',
			listings: '0',
			avatars: '0',
			disputes: '0'
		});
		const [real] = await db
			.select({ title: schema.repairRequest.title })
			.from(schema.repairRequest)
			.where(eq(schema.repairRequest.customerId, 'real-user'));
		expect(real.title).toBe('Echte Anfrage');

		// Wiping again is a no-op.
		expect((await wipeDemoData(db, deps)).users).toBe(0);
	});
});
