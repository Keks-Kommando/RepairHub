import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { exportUserData } from '#lib/server/account.ts';
import { limitUserOrRespond } from '#lib/server/rate-limit.ts';

/** "Meine Daten exportieren" (#16): a JSON download of everything stored about the user. */
export const POST: RequestHandler = async (event) => {
	const user = event.locals.user;
	if (!user) error(401, 'Nicht angemeldet');
	await limitUserOrRespond(event, 'export');

	const data = await exportUserData(user.id);
	const day = new Date().toISOString().slice(0, 10);
	return new Response(JSON.stringify(data, null, 2), {
		headers: {
			'Content-Type': 'application/json; charset=utf-8',
			'Content-Disposition': `attachment; filename="repairhub-daten-${day}.json"`,
			'Cache-Control': 'no-store'
		}
	});
};
