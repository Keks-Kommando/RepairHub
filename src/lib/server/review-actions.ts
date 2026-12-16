import { fail, type RequestEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { failOnDomainError } from '#lib/server/errors.ts';
import { removeReview } from '#lib/server/reviews.ts';

/** Admins can take down a review (Technical.md 3.10), from any profile page that lists them. */
export async function removeReviewAction({ request, locals }: RequestEvent) {
	if (!locals.user?.isAdmin) return fail(403, { message: 'Nicht erlaubt.' });
	const reviewId = (await request.formData()).get('reviewId')?.toString() ?? '';
	if (!z.uuid().safeParse(reviewId).success) return fail(400, { message: 'Ungültig.' });
	try {
		await removeReview(reviewId);
	} catch (e) {
		return failOnDomainError(e);
	}
}
