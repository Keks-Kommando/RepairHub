import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { reportSchema } from '#lib/reports.ts';
import { DomainError } from '#lib/server/errors.ts';
import { limitUserOrRespond } from '#lib/server/rate-limit.ts';
import { createReport } from '#lib/server/reports.ts';

/** "Melden" (#52) from any page: the dialog posts here and shows the answer in place. */
export const POST: RequestHandler = async (event) => {
	const user = event.locals.user;
	if (!user) error(401, 'Bitte melde dich an, um etwas zu melden.');

	const parsed = reportSchema.safeParse(await event.request.json().catch(() => null));
	if (!parsed.success) error(400, parsed.error.issues[0]?.message ?? 'Ungültige Meldung');

	await limitUserOrRespond(event, 'report');
	try {
		await createReport(user.id, parsed.data);
	} catch (e) {
		if (e instanceof DomainError) error(409, e.message);
		throw e;
	}
	return json({ ok: true });
};
