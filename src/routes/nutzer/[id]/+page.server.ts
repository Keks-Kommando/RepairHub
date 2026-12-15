import { error } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getPublicProfile } from '#lib/server/profiles.ts';
import { hasRepairerPage } from '#lib/server/repairers.ts';
import { listOpenRequests } from '#lib/server/requests.ts';
import { removeReviewAction } from '#lib/server/review-actions.ts';
import { getRatingSummary, listReviewsAbout } from '#lib/server/reviews.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	const profile = await getPublicProfile(params.id);
	// Banned users' profiles are hidden, except from admins.
	if (!profile || (profile.bannedAt && !locals.user?.isAdmin)) error(404, 'Nutzer nicht gefunden');
	const [openRequests, ratings, reviews, isRepairer] = await Promise.all([
		listOpenRequests({ customerId: profile.id, limit: 20 }),
		getRatingSummary(profile.id),
		listReviewsAbout(profile.id),
		hasRepairerPage(profile.id)
	]);
	return {
		profile,
		openRequests,
		ratings,
		reviews,
		isRepairer,
		isOwn: locals.user?.id === profile.id,
		isAdmin: Boolean(locals.user?.isAdmin)
	};
};

export const actions: Actions = {
	removeReview: removeReviewAction
};
