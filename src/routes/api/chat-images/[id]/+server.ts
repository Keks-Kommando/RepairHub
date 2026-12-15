import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { getChatImageForUser } from '#lib/server/conversations.ts';
import { chatImageSignedUrl, CHAT_IMAGE_URL_SECONDS } from '#lib/server/storage.ts';

/**
 * A chat image (#40) for `<img src>`: checks that the user is in the conversation (or an admin)
 * and redirects to a signed URL that works for 60 seconds. The page can stay open for hours,
 * because every new load of this URL signs again.
 */
export const GET: RequestHandler = async ({ params, locals }) => {
	const user = locals.user;
	if (!user) error(401, 'Nicht angemeldet');
	if (!z.uuid().safeParse(params.id).success) error(404, 'Nicht gefunden');

	const path = await getChatImageForUser(params.id, user.id, Boolean(user.isAdmin));
	if (!path) error(404, 'Nicht gefunden');

	// A plain 302 to Supabase (SvelteKit's redirect() refuses other sites). The browser may reuse
	// it a little, never longer than the signed URL works.
	return new Response(null, {
		status: 302,
		headers: {
			Location: await chatImageSignedUrl(path),
			'Cache-Control': `private, max-age=${CHAT_IMAGE_URL_SECONDS - 10}`
		}
	});
};
