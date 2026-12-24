import { error } from '@sveltejs/kit';
import { z } from 'zod';
import type { PageServerLoad } from './$types';
import { getListing } from '#lib/server/listings.ts';

export const load: PageServerLoad = async ({ params, locals }) => {
	if (!z.uuid().safeParse(params.id).success) error(404, 'Leistung nicht gefunden');
	// Switched off, hidden or of a banned repairer: only the owner and admins still see it.
	const listing = await getListing(params.id, locals.user ?? undefined);
	if (!listing) error(404, 'Leistung nicht gefunden');
	return { listing, isOwn: locals.user?.id === listing.repairerId };
};
