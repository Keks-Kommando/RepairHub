import { error, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { openNotification } from '#lib/server/notifications.ts';
import { loginUrl } from '#lib/server/redirect.ts';

/** Clicking a notification: marks it read, then goes where it points. Works without JavaScript. */
export const GET: RequestHandler = async (event) => {
	const user = event.locals.user;
	if (!user) redirect(302, loginUrl(event.url));
	if (!z.uuid().safeParse(event.params.id).success) error(404, 'Nicht gefunden');
	const href = await openNotification(user.id, event.params.id);
	if (!href) error(404, 'Nicht gefunden');
	// Only our own paths, never another site.
	redirect(303, href.startsWith('/') && !href.startsWith('//') ? href : '/benachrichtigungen');
};
