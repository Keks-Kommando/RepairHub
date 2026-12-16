import type { LayoutServerLoad } from './$types';
import { requireAdmin } from '#lib/server/admin.ts';
import { isSuperAdmin } from '#lib/server/superadmin.ts';
import { countOpenReports } from '#lib/server/reports.ts';
import { countOpenDisputes } from '#lib/server/disputes.ts';
import { mailConfigured } from '#lib/server/mail.ts';
import { google } from '#lib/server/app-origin.ts';

export const load: LayoutServerLoad = async (event) => {
	requireAdmin(event);
	// Re-run after a report is handled, for the counter in the nav.
	event.depends('app:reports');
	const [openReports, openDisputes] = await Promise.all([countOpenReports(), countOpenDisputes()]);
	const superAdmin = isSuperAdmin(event.locals);
	return {
		isSuperAdmin: superAdmin,
		openReports,
		openDisputes,
		// #51, #12: the super admin sees what still needs a key (Admin → Einrichtung).
		setupMissing: superAdmin
			? [!mailConfigured && 'E-Mail-Versand', !google.enabled && 'Google-Anmeldung'].filter(
					(x): x is string => Boolean(x)
				)
			: []
	};
};
