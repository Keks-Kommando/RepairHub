import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/admin.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { listReports, resolveReport, type ResolveAction } from '#lib/server/reports.ts';

const actions_ = ['hide', 'ban', 'resolve', 'dismiss'] as const;

export const load: PageServerLoad = async (event) => {
	requireAdmin(event);
	const view = event.url.searchParams.get('ansicht') === 'erledigt' ? 'done' : 'open';
	return { view, reports: await listReports(view) };
};

export const actions: Actions = {
	/** One quick action for a report; closes every open report on the same target. */
	resolve: async (event) => {
		const admin = requireAdmin(event);
		const form = await event.request.formData();
		const reportId = form.get('reportId')?.toString() ?? '';
		const action = form.get('action')?.toString() as ResolveAction;
		const note = (form.get('note')?.toString() ?? '').trim().slice(0, 1000);
		if (!reportId || !actions_.includes(action)) return fail(400, { message: 'Ungültige Aktion.' });
		try {
			const closed = await resolveReport(admin.id, reportId, action, note);
			return { done: closed > 1 ? `${closed} Meldungen erledigt.` : 'Meldung erledigt.' };
		} catch (e) {
			return failOnDomainError(e);
		}
	}
};
