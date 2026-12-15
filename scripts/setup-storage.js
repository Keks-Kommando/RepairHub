// Creates (or updates) the storage buckets. Run once per Supabase project.
// Usage: pnpm storage:setup          both buckets
//        pnpm storage:setup chat     only the private chat bucket (#40)
//        pnpm storage:setup photos   only the public request photo bucket (#22)
// Uses SUPABASE_URL, SUPABASE_SECRET_KEY, STORAGE_BUCKET and CHAT_BUCKET from .env.
// Only the origin, in case the URL was copied with `/rest/v1/` at the end.
const url = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : undefined;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
	console.error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set');
	process.exit(1);
}

const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
// Matches PHOTO_MAX_BYTES in src/lib/server/storage.ts. The browser shrinks every image to
// WebP, or to JPEG in Safari, which can't encode WebP.
const limits = {
	file_size_limit: 2 * 1024 * 1024,
	allowed_mime_types: ['image/webp', 'image/jpeg']
};

const buckets = {
	// Request photos are public like the request itself.
	photos: { id: process.env.STORAGE_BUCKET || 'request-photos', public: true },
	// Chat images are private: only signed URLs, handed out to the two participants and admins.
	chat: { id: process.env.CHAT_BUCKET || 'chat-images', public: false }
};

const only = process.argv[2];
if (only && !(only in buckets)) {
	console.error(`Unknown bucket "${only}". Use one of: ${Object.keys(buckets).join(', ')}`);
	process.exit(1);
}

for (const [name, bucket] of Object.entries(buckets)) {
	if (only && name !== only) continue;
	const settings = { public: bucket.public, ...limits };
	let res = await fetch(`${url}/storage/v1/bucket`, {
		method: 'POST',
		headers,
		body: JSON.stringify({ id: bucket.id, name: bucket.id, ...settings })
	});
	let action = 'Created';
	let body = res.ok ? '' : await res.text();
	if (body.includes('already exists')) {
		res = await fetch(`${url}/storage/v1/bucket/${bucket.id}`, {
			method: 'PUT',
			headers,
			body: JSON.stringify({ id: bucket.id, ...settings })
		});
		action = 'Updated';
		body = res.ok ? '' : await res.text();
	}
	if (!res.ok) {
		console.error(`Failed for "${bucket.id}": ${res.status} ${body}`);
		process.exit(1);
	}
	console.log(
		`${action} ${bucket.public ? 'public' : 'PRIVATE'} bucket "${bucket.id}" (WebP/JPEG only, max 2 MB per file).`
	);
}
