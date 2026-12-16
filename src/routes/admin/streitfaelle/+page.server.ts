import type { PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/admin.ts';
import { listDisputes } from '#lib/server/disputes.ts';

export const load: PageServerLoad = async (event) => {
	requireAdmin(event);
	const view = event.url.searchParams.get('ansicht') === 'entschieden' ? 'resolved' : 'open';
	return { view, disputes: await listDisputes(view) };
};
