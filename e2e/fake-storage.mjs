// A tiny in-memory stand-in for Supabase Storage's REST API, so the E2E run never touches a real
// bucket. It covers exactly what src/lib/server/storage.ts and the browser uploads use.
// GET /__files lists what is stored (for assertions).
import http from 'node:http';

const PORT = Number(process.env.FAKE_STORAGE_PORT ?? 54399);
const files = new Map(); // "bucket/path" -> { body: Buffer, type: string }

const cors = {
	'Access-Control-Allow-Origin': '*',
	'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
	'Access-Control-Allow-Headers': '*',
	'Access-Control-Expose-Headers': 'content-range'
};

function send(res, status, body, headers = {}) {
	const isBuffer = Buffer.isBuffer(body);
	res.writeHead(status, {
		...cors,
		'Content-Type': isBuffer
			? (headers['Content-Type'] ?? 'application/octet-stream')
			: 'application/json',
		...headers
	});
	res.end(isBuffer ? body : JSON.stringify(body));
}

const read = (req) =>
	new Promise((resolve) => {
		const chunks = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => resolve(Buffer.concat(chunks)));
	});

http
	.createServer(async (req, res) => {
		const url = new URL(req.url, `http://localhost:${PORT}`);
		const path = decodeURIComponent(url.pathname);
		if (req.method === 'OPTIONS') return send(res, 204, {});
		if (path === '/__files') return send(res, 200, [...files.keys()]);

		const m = path.match(/^\/storage\/v1\/object\/(.*)$/);
		if (!m) return send(res, 404, { message: 'not found' });
		const rest = m[1];
		const body = await read(req);

		// Signed upload URL, then the browser's PUT to it.
		let r = rest.match(/^upload\/sign\/(.+)$/);
		if (r && req.method === 'POST') {
			return send(res, 200, { url: `/object/upload/sign/${r[1]}?token=e2e` });
		}
		if (r && req.method === 'PUT') {
			files.set(r[1], { body, type: req.headers['content-type'] ?? 'application/octet-stream' });
			return send(res, 200, { Key: r[1] });
		}

		// Read (server checks the first bytes with a Range header) and public/signed downloads.
		r = rest.match(/^(?:authenticated|public)\/(.+)$/) ?? rest.match(/^sign\/(.+)$/);
		if (r && req.method === 'GET') {
			const file = files.get(r[1]);
			if (!file) return send(res, 404, { message: 'Object not found' });
			const range = req.headers.range?.match(/bytes=(\d+)-(\d+)/);
			if (range) {
				const [from, to] = [Number(range[1]), Math.min(Number(range[2]), file.body.length - 1)];
				return send(res, 206, file.body.subarray(from, to + 1), {
					'Content-Type': file.type,
					'Content-Range': `bytes ${from}-${to}/${file.body.length}`
				});
			}
			return send(res, 200, file.body, { 'Content-Type': file.type });
		}

		// Signed download links: one path, or many at once.
		if (rest.startsWith('sign/') && req.method === 'POST') {
			const target = rest.slice('sign/'.length);
			if (target.includes('/'))
				return send(res, 200, { signedURL: `/object/sign/${target}?token=e2e` });
			const { paths = [] } = JSON.parse(body.toString() || '{}');
			return send(
				res,
				200,
				paths.map((p) => ({ path: p, signedURL: `/object/sign/${target}/${p}?token=e2e` }))
			);
		}

		if (rest.startsWith('list/') && req.method === 'POST') return send(res, 200, []);

		// Delete: { prefixes: [...] } in the bucket.
		r = rest.match(/^([^/]+)$/);
		if (r && req.method === 'DELETE') {
			const { prefixes = [] } = JSON.parse(body.toString() || '{}');
			const deleted = prefixes.filter((p) => files.delete(`${r[1]}/${p}`));
			return send(
				res,
				200,
				deleted.map((name) => ({ name }))
			);
		}

		send(res, 404, { message: `unsupported ${req.method} ${path}` });
	})
	.listen(PORT, '127.0.0.1', () => console.log(`fake storage on ${PORT}`));
