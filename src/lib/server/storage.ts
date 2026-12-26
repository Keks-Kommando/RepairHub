// Supabase Storage over its REST API (Technical.md 8: only reached through our server).
// Request photos are public like the request itself, so they sit in a public bucket and are
// served straight from Supabase. File names are random UUIDs, so they can't be guessed.
// Chat images (#40) are private: they sit in a private bucket and are only handed out as
// short-lived signed URLs to the two participants and admins (/api/chat-images/[id]).
import { CHAT_BUCKET, SUPABASE_SECRET_KEY, SUPABASE_URL, STORAGE_BUCKET } from '$app/env/private';
import { inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { listingImage, requestImage } from '#lib/server/db/schema.ts';
import { DomainError } from '#lib/server/errors.ts';
import { thumbPathOf, withThumbPaths } from '#lib/photo-paths.ts';
export { MAX_PHOTOS as MAX_REQUEST_PHOTOS } from '#lib/schemas/request.ts';

/** Same limit as the bucket (scripts/setup-storage.js). Photos are ~200–500 KB after shrinking. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

export const storageEnabled = Boolean(SUPABASE_URL && SUPABASE_SECRET_KEY);

/** The buckets this deployment uses, e.g. for the orphan cleanup (#49). */
export const storageBuckets = { photos: STORAGE_BUCKET, chat: CHAT_BUCKET } as const;

function config() {
	if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
		throw new DomainError('Foto-Upload ist auf diesem Server noch nicht eingerichtet.');
	}
	return {
		base: `${SUPABASE_URL}/storage/v1`,
		// New `sb_secret_…` keys go in `apikey`; legacy JWT keys also need `Authorization`.
		headers: { apikey: SUPABASE_SECRET_KEY, Authorization: `Bearer ${SUPABASE_SECRET_KEY}` }
	};
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

// The browser shrinks photos to WebP; Safari can't encode WebP, so it sends JPEG instead.
export const photoTypes = { 'image/webp': 'webp', 'image/jpeg': 'jpg' } as const;
export type PhotoType = keyof typeof photoTypes;

/** `<userId>/<uuid>.<ext>`: the first segment tells whose upload it is. */
const PHOTO_PATH = /^([A-Za-z0-9_-]{1,64})\/[0-9a-f-]{36}\.(webp|jpg)$/;

export function isOwnPhotoPath(path: string, userId: string): boolean {
	return PHOTO_PATH.exec(path)?.[1] === userId;
}

export function photoUrl(path: string): string {
	return `${SUPABASE_URL ?? ''}/storage/v1/object/public/${STORAGE_BUCKET}/${encodePath(path)}`;
}

/** The small copy for cards when the photo has one, else the original (older photos). */
export function thumbUrl(path: string, hasThumb: boolean): string {
	return photoUrl(hasThumb ? thumbPathOf(path) : path);
}

/** Signed URLs the browser can PUT one image each to, valid for 2 hours. */
async function createUploads(bucket: string, paths: string[]) {
	const { base, headers } = config();
	return Promise.all(
		paths.map(async (path) => {
			const res = await fetch(`${base}/object/upload/sign/${bucket}/${encodePath(path)}`, {
				method: 'POST',
				headers
			});
			if (!res.ok) throw new Error(`Storage sign failed: ${res.status} ${await res.text()}`);
			const { url } = (await res.json()) as { url: string };
			return { path, uploadUrl: `${base}${url}` };
		})
	);
}

/** Upload URLs for new photos, each with a second one for its thumbnail (`…_thumb.<ext>`). */
export async function createPhotoUploads(userId: string, types: PhotoType[]) {
	const paths = types.map((type) => `${userId}/${crypto.randomUUID()}.${photoTypes[type]}`);
	const signed = await createUploads(STORAGE_BUCKET, withThumbPaths(paths));
	return paths.map((path, i) => ({
		path,
		uploadUrl: signed[2 * i].uploadUrl,
		thumbUploadUrl: signed[2 * i + 1].uploadUrl
	}));
}

/** Server-side upload of a WebP file to `path` (demo data, #61): signed upload URL, then PUT. */
export async function uploadPhoto(path: string, bytes: Uint8Array) {
	const [{ uploadUrl }] = await createUploads(STORAGE_BUCKET, [path]);
	const res = await fetch(uploadUrl, {
		method: 'PUT',
		headers: { 'Content-Type': 'image/webp' },
		body: new Uint8Array(bytes)
	});
	if (!res.ok) throw new Error(`Storage upload failed: ${res.status} ${await res.text()}`);
}

/**
 * Checks that an uploaded photo exists, really is an image of the type its name says, and is
 * within the size limit. Reads only the first 16 bytes.
 */
export function verifyPhoto(path: string): Promise<boolean> {
	return verifyImage(STORAGE_BUCKET, path);
}

async function verifyImage(bucket: string, path: string): Promise<boolean> {
	const { base, headers } = config();
	const res = await fetch(`${base}/object/authenticated/${bucket}/${encodePath(path)}`, {
		headers: { ...headers, Range: 'bytes=0-15' }
	});
	if (!res.ok) return false;
	const bytes = new Uint8Array(await res.arrayBuffer());
	const total = Number(res.headers.get('content-range')?.split('/')[1] ?? bytes.length);
	const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
	const isType = path.endsWith('.webp')
		? ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP'
		: bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
	return isType && total <= PHOTO_MAX_BYTES;
}

export const PHOTO_IN_USE = 'Ein Foto gehört schon zu einer anderen Anfrage oder Leistung.';

/**
 * Of these photo paths, the ones a request or a listing already uses. Both tables share the
 * bucket, and each row's file is deleted when the row goes, so one file may only have one row.
 */
export async function photosInUse(paths: string[]): Promise<Set<string>> {
	if (!paths.length) return new Set();
	const rows = await db
		.select({ path: requestImage.storagePath })
		.from(requestImage)
		.where(inArray(requestImage.storagePath, paths))
		.union(
			db
				.select({ path: listingImage.storagePath })
				.from(listingImage)
				.where(inArray(listingImage.storagePath, paths))
		);
	return new Set(rows.map((r) => r.path));
}

/**
 * Checks photos the user just uploaded: own upload folder, not used by any request or listing
 * yet (else removing it from one would delete the other's file), and the file is a real WebP
 * image. Photos already attached (to the request or listing) (`known`) are not checked again.
 * Returns the new photos whose thumbnail arrived too (a missing one is fine: cards then load
 * the original).
 */
export async function verifyNewPhotos(
	userId: string,
	paths: string[],
	known = new Set<string>()
): Promise<Set<string>> {
	const fresh = paths.filter((p) => !known.has(p));
	if (fresh.some((p) => !isOwnPhotoPath(p, userId))) throw new DomainError('Ungültiges Foto.');
	if ((await photosInUse(fresh)).size) throw new DomainError(PHOTO_IN_USE);
	const [ok, thumbs] = await Promise.all([
		Promise.all(fresh.map(verifyPhoto)),
		Promise.all(fresh.map((p) => verifyPhoto(thumbPathOf(p))))
	]);
	if (ok.includes(false)) {
		throw new DomainError('Ein Foto ist nicht angekommen. Bitte entferne es und lade es neu hoch.');
	}
	return new Set(fresh.filter((_, i) => thumbs[i]));
}

/**
 * Best effort: a leftover file only costs storage, so failures are logged, not thrown.
 * Takes the photos' own paths and removes their thumbnails along with them.
 */
export function deletePhotos(paths: string[]) {
	return deleteFiles(STORAGE_BUCKET, withThumbPaths(paths));
}

async function deleteFiles(bucket: string, paths: string[]) {
	if (!paths.length || !storageEnabled) return;
	const { base, headers } = config();
	try {
		const res = await fetch(`${base}/object/${bucket}`, {
			method: 'DELETE',
			headers: { ...headers, 'Content-Type': 'application/json' },
			body: JSON.stringify({ prefixes: paths })
		});
		if (!res.ok) console.error('Storage delete failed', res.status, await res.text());
	} catch (e) {
		console.error('Storage delete failed', e);
	}
}

// ---------------------------------------------------------------------------
// Chat images (#40)

import { chatImagePath } from '#lib/chat-images.ts';
export { MAX_CHAT_IMAGES } from '#lib/chat-images.ts';

export function createChatImageUploads(conversationId: string, userId: string, types: PhotoType[]) {
	return createUploads(
		CHAT_BUCKET,
		types.map((type) => chatImagePath(conversationId, userId, photoTypes[type]))
	);
}

export function verifyChatImage(path: string): Promise<boolean> {
	return verifyImage(CHAT_BUCKET, path);
}

/** How long a link to a chat image works. The page asks for a new one on every load. */
export const CHAT_IMAGE_URL_SECONDS = 60;

export async function chatImageSignedUrl(path: string): Promise<string> {
	const { base, headers } = config();
	const res = await fetch(`${base}/object/sign/${CHAT_BUCKET}/${encodePath(path)}`, {
		method: 'POST',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ expiresIn: CHAT_IMAGE_URL_SECONDS })
	});
	if (!res.ok) throw new Error(`Storage sign failed: ${res.status} ${await res.text()}`);
	const { signedURL } = (await res.json()) as { signedURL: string };
	return `${base}${signedURL}`;
}

export function deleteChatImages(paths: string[]) {
	return deleteFiles(CHAT_BUCKET, paths);
}

/**
 * Deletes files and returns how many Storage removed. Unlike the best-effort helpers above it
 * throws, so the cleanup job can report a failure.
 */
export async function deleteStorageObjects(bucket: string, paths: string[]): Promise<number> {
	if (!paths.length) return 0;
	const { base, headers } = config();
	const res = await fetch(`${base}/object/${bucket}`, {
		method: 'DELETE',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ prefixes: paths })
	});
	if (!res.ok) throw new Error(`Storage delete failed: ${res.status} ${await res.text()}`);
	return ((await res.json()) as unknown[]).length;
}

/** Signed links for many chat images at once (data export, #16), valid for `seconds`. */
export async function chatImageSignedUrls(paths: string[], seconds: number) {
	if (!paths.length) return new Map<string, string>();
	const { base, headers } = config();
	const res = await fetch(`${base}/object/sign/${CHAT_BUCKET}`, {
		method: 'POST',
		headers: { ...headers, 'Content-Type': 'application/json' },
		body: JSON.stringify({ expiresIn: seconds, paths })
	});
	if (!res.ok) throw new Error(`Storage sign failed: ${res.status} ${await res.text()}`);
	const signed = (await res.json()) as { path: string; signedURL: string | null }[];
	return new Map(
		signed.filter((s) => s.signedURL).map((s) => [s.path, `${base}${s.signedURL}`] as const)
	);
}
