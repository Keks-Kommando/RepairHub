import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import type { Actions, PageServerLoad } from './$types';
import {
	listNotifications,
	markAllNotificationsRead,
	markNotificationRead
} from '#lib/server/notifications.ts';
import { loginUrl } from '#lib/server/redirect.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	// Polled with the nav badge, so the list stays current while the page is open.
	event.depends('app:unread');
	return { notifications: await listNotifications(user.id) };
};

export const actions: Actions = {
	read: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const id = (await event.request.formData()).get('id')?.toString() ?? '';
		if (!z.uuid().safeParse(id).success) return fail(400, { message: 'Ungültig.' });
		await markNotificationRead(user.id, id);
	},
	readAll: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		await markAllNotificationsRead(user.id);
	}
};
