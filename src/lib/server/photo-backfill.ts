// One-off backfill for photos from before thumbnails and stored sizes (perf follow-ups):
// every `request_image` / `listing_image` without a thumbnail, and every `request_image` without
// a pixel size, gets them from its original in storage. Run by scripts/backfill-photos.ts.
//
// Script only: it imports `sharp`, a dev dependency, so app code must never import this module.
// Takes the database and the storage calls as arguments and imports no app config.
//
// Resumable: a row is updated right after its thumbnail is uploaded and then no longer matches,
// so a run that stops halfway just continues on the next start. Thumbnail uploads overwrite, so
// a thumbnail left from a run that died before its row update is simply made again.
import { and, asc, eq, gt, isNull, not, or, sql } from 'drizzle-orm';
import sharp from 'sharp';
import * as schema from '#lib/server/db/schema.ts';
import { THUMB_MAX_SIDE_PX, thumbPathOf } from '#lib/photo-paths.ts';
import type { Db } from '#lib/server/test-accounts.ts';

export interface BackfillDeps {
	/** The original's bytes, or null when the file is not in storage (404). */
	download(path: string): Promise<Uint8Array | null>;
	/** Uploads (and overwrites) a file in the photo bucket. */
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
}

type Row = {
	id: string;
	storagePath: string;
	hasThumb: boolean;
	width: number | null;
	height: number | null;
};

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

export async function backfillPhotos(
	db: Db,
	deps: BackfillDeps,
	options: BackfillOptions
): Promise<BackfillResult> {
	const log = options.log ?? (() => {});
	const batchSize = options.batchSize ?? 50;
	const concurrency = options.concurrency ?? 4;
	const limit = options.limit ?? Infinity;

	const ri = schema.requestImage;
	const li = schema.listingImage;
	const riNeeds = or(not(ri.hasThumb), isNull(ri.width), isNull(ri.height))!;
	const liNeeds = not(li.hasThumb);
	const tables = [
		{
			name: 'request_image',
			table: ri,
			hasSize: true,
			needs: riNeeds,
			fetch: (after: string, n: number) =>
				db
					.select({
						id: ri.id,
						storagePath: ri.storagePath,
						hasThumb: ri.hasThumb,
						width: ri.width,
						height: ri.height
					})
					.from(ri)
					.where(and(riNeeds, gt(ri.id, after)))
					.orderBy(asc(ri.id))
					.limit(n),
			save: (row: Row, width: number, height: number) =>
				db
					.update(ri)
					.set({
						hasThumb: true,
						width: sql`coalesce(${ri.width}, ${width})`,
						height: sql`coalesce(${ri.height}, ${height})`
					})
					.where(eq(ri.id, row.id))
		},
		{
			name: 'listing_image',
			table: li,
			hasSize: false,
			needs: liNeeds,
			fetch: (after: string, n: number) =>
				db
					.select({
						id: li.id,
						storagePath: li.storagePath,
						hasThumb: li.hasThumb,
						width: sql<number | null>`null`,
						height: sql<number | null>`null`
					})
					.from(li)
					.where(and(liNeeds, gt(li.id, after)))
					.orderBy(asc(li.id))
					.limit(n),
			save: (row: Row) => db.update(li).set({ hasThumb: true }).where(eq(li.id, row.id))
		}
	] as const;

	const result: BackfillResult = { requestImages: emptyCounts(), listingImages: emptyCounts() };

	for (const t of tables) {
		const counts = t.name === 'request_image' ? result.requestImages : result.listingImages;
		const [c] = await db
			.select({
				pending: sql<number>`count(*)::int`,
				needThumb: sql<number>`(count(*) filter (where not ${t.table.hasThumb}))::int`,
				needSize: t.hasSize
					? sql<number>`(count(*) filter (where ${ri.width} is null or ${ri.height} is null))::int`
					: sql<number>`0`
			})
			.from(t.table)
			.where(t.needs);
		Object.assign(counts, c);
		log(
			`${t.name}: ${c.pending} to do (${c.needThumb} without thumbnail` +
				(t.hasSize ? `, ${c.needSize} without size)` : ')')
		);
		if (!options.apply || !c.pending) continue;

		const processRow = async (row: Row) => {
			const needThumb = !row.hasThumb;
			const needSize = t.hasSize && (row.width === null || row.height === null);
			try {
				const original = await deps.download(row.storagePath);
				if (!original) {
					counts.missing++;
					log(`  missing in storage: ${row.storagePath}`);
					return;
				}
				const made = await makeThumb(original, row.storagePath);
				if (needThumb) {
					await deps.upload(thumbPathOf(row.storagePath), made.thumb, made.contentType);
				}
				await t.save(row, made.width, made.height);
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
