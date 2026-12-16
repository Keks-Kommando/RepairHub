import type { LayoutServerLoad } from './$types';
import { requireAdmin } from '#lib/server/admin.ts';
import { isSuperAdmin } from '#lib/server/superadmin.ts';
import { countOpenReports } from '#lib/server/reports.ts';

export const load: LayoutServerLoad = async (event) => {
	requireAdmin(event);
	// Re-run after a report is handled, for the counter in the nav.
	event.depends('app:reports');
	return { isSuperAdmin: isSuperAdmin(event.locals), openReports: await countOpenReports() };
};
