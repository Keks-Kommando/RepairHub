import { error, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getPublicRepairer } from '#lib/server/repairers.ts';
import { removeReviewAction } from '#lib/server/review-actions.ts';
import { getRatingSummary, listReviewsAbout } from '#lib/server/reviews.ts';
import { getPublicProfile } from '#lib/server/profiles.ts';
import { listPublicListingsOf } from '#lib/server/listings.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	const repairer = await getPublicRepairer(params.id);
	if (!repairer) {
		// No repairer profile switched on: the normal profile still exists (or 404s there).
		if (await getPublicProfile(params.id)) redirect(307, `/nutzer/${params.id}`);
		error(404, 'Reparateur nicht gefunden');
	}
	// Banned users' profiles are hidden, except from admins (same as /nutzer/[id]).
	if (repairer.bannedAt && !locals.user?.isAdmin) error(404, 'Reparateur nicht gefunden');

	const [ratings, reviews, listings] = await Promise.all([
		getRatingSummary(repairer.id),
		listReviewsAbout(repairer.id, { direction: 'customer_to_repairer' }),
		listPublicListingsOf(repairer.id)
	]);
	return {
		repairer,
		rating: ratings.asRepairer,
		reviews,
		listings,
		isOwn: locals.user?.id === repairer.id,
		isAdmin: Boolean(locals.user?.isAdmin)
	};
};

export const actions: Actions = {
	removeReview: removeReviewAction
};
