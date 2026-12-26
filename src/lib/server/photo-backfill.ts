// One-off backfill for photos from before thumbnails and stored sizes (perf follow-ups):
// every `request_image` / `listing_image` without a thumbnail or a pixel size gets them from its
// original in storage, and every `message_image` (chat, private bucket) without a size gets its
// size (chat images have no thumbnails). Run by scripts/backfill-photos.ts.
//
// Script only: it imports `sharp`, a dev dependency, so app code must never import this module.
// Takes the database and the storage calls as arguments and imports no app config.
//
// Resumable: a row is updated right after its thumbnail is uploaded and then no longer matches,
// so a run that stops halfway just continues on the next start. Thumbnail uploads overwrite, so
// a thumbnail left from a run that died before its row update is simply made again.
import { and, asc, eq, gt, isNull, not, or, sql, type SQL } from 'drizzle-orm';
import sharp from 'sharp';
import * as schema from '#lib/server/db/schema.ts';
import { THUMB_MAX_SIDE_PX, thumbPathOf } from '#lib/photo-paths.ts';
import type { Db } from '#lib/server/test-accounts.ts';

/** `photos`: the public photo bucket (requests, listings); `chat`: the private chat bucket. */
export type Bucket = 'photos' | 'chat';

export interface BackfillDeps {
	/** The original's bytes, or null when the file is not in storage (404). */
	download(path: string, bucket: Bucket): Promise<Uint8Array | null>;
	/** Uploads (and overwrites) a file in the photo bucket (thumbnails only, never chat). */
	upload(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
}

export interface BackfillOptions {
	/** false: only count what would be done, touch neither storage nor the database. */
	apply: boolean;
	/** Rows read per query. */
	batchSize?: number;
	/** Photos processed at the same time within a batch. */
	concurrency?: number;
	/** Stop after this many photos (per table), e.g. for a first small run. */
	limit?: number;
	log?: (line: string) => void;
}

export interface TableCounts {
	/** Rows that need something (a thumbnail, a size or both). */
	pending: number;
	needThumb: number;
	needSize: number;
	/** Applied runs only: */
	done: number;
	thumbsMade: number;
	sizesSet: number;
	/** The original is not in storage: left as it is. */
	missing: number;
	/** Not an image sharp can read, or an upload failed: left as it is, see the log. */
	failed: number;
}

export interface BackfillResult {
	requestImages: TableCounts;
	listingImages: TableCounts;
	messageImages: TableCounts;
}

type Row = {
	id: string;
	storagePath: string;
	hasThumb: boolean;
	width: number | null;
	height: number | null;
};

/** Pixel size as displayed (EXIF orientation applied); throws for a file that is no image. */
export async function imageSize(bytes: Uint8Array) {
	const { width, height } = (await sharp(bytes, { failOn: 'error' }).metadata()).autoOrient;
	return { width, height };
}

/** Pixel size as displayed (EXIF orientation applied) and a thumbnail in the original's format. */
export async function makeThumb(bytes: Uint8Array, path: string) {
	const image = sharp(bytes, { failOn: 'error' });
	const meta = await image.metadata();
	const { width, height } = meta.autoOrient;
	const resized = image.autoOrient().resize({
		width: THUMB_MAX_SIDE_PX,
		height: THUMB_MAX_SIDE_PX,
		fit: 'inside',
		withoutEnlargement: true
	});
	// Same qualities as the browser's thumbnails (src/lib/images.ts).
	const jpeg = path.endsWith('.jpg');
	const thumb = jpeg
		? await resized.jpeg({ quality: 85 }).toBuffer()
		: await resized.webp({ quality: 82 }).toBuffer();
	return {
		width,
		height,
		thumb: new Uint8Array(thumb),
		contentType: jpeg ? 'image/jpeg' : 'image/webp'
	};
}

const emptyCounts = (): TableCounts => ({
	pending: 0,
	needThumb: 0,
	needSize: 0,
	done: 0,
	thumbsMade: 0,
	sizesSet: 0,
	missing: 0,
	failed: 0
});

const LOWEST_UUID = '00000000-0000-0000-0000-000000000000';

type Table = typeof schema.requestImage | typeof schema.listingImage | typeof schema.messageImage;

/** One table to backfill: which bucket its files are in and whether it has thumbnails. */
interface TableSpec {
	name: 'request_image' | 'listing_image' | 'message_image';
	key: keyof BackfillResult;
	table: Table;
	bucket: Bucket;
	needs: SQL;
	needThumbSql: SQL;
	needSizeSql: SQL;
	fetch(after: string, n: number): Promise<Row[]>;
	save(row: Row, width: number, height: number): Promise<unknown>;
	thumbs: boolean;
}

export async function backfillPhotos(
	db: Db,
	deps: BackfillDeps,
	options: BackfillOptions
): Promise<BackfillResult> {
	const log = options.log ?? (() => {});
	const batchSize = options.batchSize ?? 50;
	const concurrency = options.concurrency ?? 4;
	const limit = options.limit ?? Infinity;

	const sizeMissing = (t: Table) => or(isNull(t.width), isNull(t.height))!;
	// A size that is already stored is never overwritten.
	const sizeSet = (t: Table, width: number, height: number) => ({
		width: sql`coalesce(${t.width}, ${width})`,
		height: sql`coalesce(${t.height}, ${height})`
	});

	/** request_image and listing_image: thumbnail and size, in the photo bucket. */
	const photoTable = (
		name: 'request_image' | 'listing_image',
		key: keyof BackfillResult,
		t: typeof schema.requestImage | typeof schema.listingImage
	): TableSpec => {
		const needs = or(not(t.hasThumb), sizeMissing(t))!;
		return {
			name,
			key,
			table: t,
			bucket: 'photos',
			thumbs: true,
			needs,
			needThumbSql: sql`not ${t.hasThumb}`,
			needSizeSql: sizeMissing(t),
			fetch: (after, n) =>
				db
					.select({
						id: t.id,
						storagePath: t.storagePath,
						hasThumb: t.hasThumb,
						width: t.width,
						height: t.height
					})
					.from(t)
					.where(and(needs, gt(t.id, after)))
					.orderBy(asc(t.id))
					.limit(n),
			save: (row, width, height) =>
				db
					.update(t)
					.set({ hasThumb: true, ...sizeSet(t, width, height) })
					.where(eq(t.id, row.id))
		};
	};

	const mi = schema.messageImage;
	const miNeeds = sizeMissing(mi);
	const tables: TableSpec[] = [
		photoTable('request_image', 'requestImages', schema.requestImage),
		photoTable('listing_image', 'listingImages', schema.listingImage),
		{
			// Chat images: private bucket, size only (they have no thumbnails).
			name: 'message_image',
			key: 'messageImages',
			table: mi,
			bucket: 'chat',
			thumbs: false,
			needs: miNeeds,
			needThumbSql: sql`false`,
			needSizeSql: miNeeds,
			fetch: (after, n) =>
				db
					.select({
						id: mi.id,
						storagePath: mi.storagePath,
						hasThumb: sql<boolean>`true`,
						width: mi.width,
						height: mi.height
					})
					.from(mi)
					.where(and(miNeeds, gt(mi.id, after)))
					.orderBy(asc(mi.id))
					.limit(n),
			save: (row, width, height) =>
				db
					.update(mi)
					.set(sizeSet(mi, width, height))
					.where(eq(mi.id, row.id))
		}
	];

	const result: BackfillResult = {
		requestImages: emptyCounts(),
		listingImages: emptyCounts(),
		messageImages: emptyCounts()
	};

	for (const t of tables) {
		const counts = result[t.key];
		const [c] = await db
			.select({
				pending: sql<number>`count(*)::int`,
				needThumb: sql<number>`(count(*) filter (where ${t.needThumbSql}))::int`,
				needSize: sql<number>`(count(*) filter (where ${t.needSizeSql}))::int`
			})
			.from(t.table)
			.where(t.needs);
		Object.assign(counts, c);
		log(
			`${t.name}: ${c.pending} to do (` +
				(t.thumbs ? `${c.needThumb} without thumbnail, ` : '') +
				`${c.needSize} without size)`
		);
		if (!options.apply || !c.pending) continue;

		const processRow = async (row: Row) => {
			const needThumb = t.thumbs && !row.hasThumb;
			const needSize = row.width === null || row.height === null;
			try {
				const original = await deps.download(row.storagePath, t.bucket);
				if (!original) {
					counts.missing++;
					log(`  missing in storage: ${row.storagePath}`);
					return;
				}
				if (needThumb) {
					const made = await makeThumb(original, row.storagePath);
					await deps.upload(thumbPathOf(row.storagePath), made.thumb, made.contentType);
					await t.save(row, made.width, made.height);
				} else {
					const { width, height } = await imageSize(original);
					await t.save(row, width, height);
				}
				counts.done++;
				if (needThumb) counts.thumbsMade++;
				if (needSize) counts.sizesSet++;
			} catch (e) {
				counts.failed++;
				log(`  failed: ${row.storagePath}: ${e instanceof Error ? e.message : String(e)}`);
			}
		};

		// Keyset over the id: rows that stay pending (missing, failed) are not read again.
		let after = LOWEST_UUID;
		let seen = 0;
		while (seen < limit) {
			const rows = await t.fetch(after, Math.min(batchSize, limit - seen));
			if (!rows.length) break;
			after = rows[rows.length - 1].id;
			seen += rows.length;
			for (let i = 0; i < rows.length; i += concurrency) {
				await Promise.all(rows.slice(i, i + concurrency).map(processRow));
			}
			log(
				`  ${t.name}: ${seen}/${c.pending} read, ${counts.done} done, ` +
					`${counts.missing} missing, ${counts.failed} failed`
			);
		}
	}
	return result;
}
