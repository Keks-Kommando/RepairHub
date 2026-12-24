import type { LayoutServerLoad } from './$types';
import { countUnreadMessages } from '#lib/server/conversations.ts';
import { countUnreadNotifications } from '#lib/server/notifications.ts';
import { merklisteNav } from '#lib/server/saved-requests.ts';
import { needsEmailVerification } from '#lib/server/auth.ts';

export const load: LayoutServerLoad = async (event) => {
	// Re-run by `invalidate('app:unread')`: polled from the layout, and after reading a chat.
	event.depends('app:unread');
	const user = event.locals.user;
	if (!user) {
		return {
			user: null,
			unreadMessages: 0,
			unreadNotifications: 0,
			merkliste: null,
			impersonation: null,
			verifyEmail: null
		};
	}
	const impersonator = event.locals.impersonator;
	const [unreadMessages, unreadNotifications, merkliste] = await Promise.all([
		countUnreadMessages(user.id),
		countUnreadNotifications(user.id),
		merklisteNav(user.id)
	]);
	return {
		user: { id: user.id, name: user.name, image: user.image ?? null, isAdmin: user.isAdmin },
		unreadMessages,
		unreadNotifications,
		// Merkliste entry in the nav (#63), with the number of saved requests still open.
		merkliste: merkliste.show ? { count: merkliste.count } : null,
		// Drives the warning banner while the super admin acts as this user.
		impersonation: impersonator ? { by: impersonator.name, isTest: user.isTest } : null,
		// #10: banner with a resend button while the email still has to be confirmed.
		verifyEmail: needsEmailVerification(user) ? user.email : null
	};
};
