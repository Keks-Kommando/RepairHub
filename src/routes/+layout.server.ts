import type { LayoutServerLoad } from './$types';
import { countUnreadMessages } from '#lib/server/conversations.ts';
import { countUnreadNotifications } from '#lib/server/notifications.ts';

export const load: LayoutServerLoad = async (event) => {
	// Re-run by `invalidate('app:unread')`: polled from the layout, and after reading a chat.
	event.depends('app:unread');
	const user = event.locals.user;
	if (!user) return { user: null, unreadMessages: 0, unreadNotifications: 0, impersonation: null };
	const impersonator = event.locals.impersonator;
	const [unreadMessages, unreadNotifications] = await Promise.all([
		countUnreadMessages(user.id),
		countUnreadNotifications(user.id)
	]);
	return {
		user: { id: user.id, name: user.name, image: user.image ?? null, isAdmin: user.isAdmin },
		unreadMessages,
		unreadNotifications,
		// Drives the warning banner while the super admin acts as this user.
		impersonation: impersonator ? { by: impersonator.name, isTest: user.isTest } : null
	};
};
