// #60 PWA service worker. Deliberately conservative: it only ever caches the build output and
// the files in static/, both identical for every user. Pages (HTML and __data.json), /api/*,
// auth, Stripe and every non-GET request go straight to the network and are never stored, so
// login, sessions, Checkout redirects and the webhook/cron endpoints behave exactly as without it.
import { self } from '$app/service-worker';
import { immutable, assets } from '$app/manifest';
import { version } from '$app/env';

// Same for every user and versioned by the build, so safe to keep until the next deploy.
// The manifest paths are relative to the base path (e.g. `_app/immutable/...`); the worker sits at
// the base, so resolving them against its own URL gives the absolute pathnames requests carry.
const PRECACHE = [...immutable, ...assets].map(
	(file) => new URL(file.path, self.location.href).pathname
);
const PRECACHED = new Set(PRECACHE);

const CACHE_PREFIX = 'repairhub-';
// The build version (a timestamp per build by default), so a deploy that only changes the
// contents of a static file (e.g. offline.html) still gets a fresh cache.
const CACHE = `${CACHE_PREFIX}${version}`;
const OFFLINE_PAGE = '/offline.html';

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((cache) => cache.addAll(PRECACHE))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
						.map((key) => caches.delete(key))
				)
			)
			.then(() => self.clients.claim())
	);
});

/** The offline fallback, or a bare 503 if even that is missing from the cache. */
async function offlineResponse(): Promise<Response> {
	const cached = await caches.match(OFFLINE_PAGE);
	return (
		cached ??
		new Response('Du bist offline.', {
			status: 503,
			headers: { 'Content-Type': 'text/plain; charset=utf-8' }
		})
	);
}

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET') return;

	const url = new URL(request.url);
	// Stripe, Google sign-in, map tiles, storage: the browser handles other origins itself.
	if (url.origin !== self.location.origin) return;
	// API, auth, webhooks, cron, uploads: never touched.
	if (url.pathname.startsWith('/api/')) return;

	if (request.mode === 'navigate') {
		// Network only: pages are personal (session, unread counts), so they are never cached.
		// The worker only steps in when the network is gone.
		event.respondWith(fetch(request).catch(offlineResponse));
		return;
	}

	if (PRECACHED.has(url.pathname)) {
		// Build files and static files: cache first, they never change within one version.
		event.respondWith(caches.match(url.pathname).then((cached) => cached ?? fetch(request)));
	}
	// Everything else (e.g. __data.json, server endpoints): the browser's default handling.
});
