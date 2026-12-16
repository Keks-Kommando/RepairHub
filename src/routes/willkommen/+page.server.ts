import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { fieldErrors } from '#lib/schemas/form.ts';
import { profileSchema } from '#lib/schemas/profile.ts';
import { lookupPlz, UNKNOWN_PLZ } from '#lib/server/geo.ts';
import { getOwnProfile, updateProfile } from '#lib/server/profiles.ts';
import { loginUrl, safeRedirectTarget } from '#lib/server/redirect.ts';

// #12: after the first Google sign-up, ask for what Google doesn't give us (name check, PLZ).

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const profile = await getOwnProfile(user.id);
	if (profile?.plz && profile.name) return redirect(302, safeRedirectTarget(event.url));
	return { name: profile?.name ?? user.name, plz: profile?.plz ?? '', city: profile?.city ?? '' };
};

export const actions: Actions = {
	default: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		const profile = await getOwnProfile(user.id);
		const raw = Object.fromEntries(await event.request.formData()) as Record<string, string>;
		const parsed = profileSchema.safeParse({ ...raw, bio: profile?.bio ?? '' });
		if (!parsed.success) return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		if (!parsed.data.plz) {
			return fail(400, { values: raw, errors: { plz: 'Bitte deine PLZ angeben' } });
		}
		if (!(await lookupPlz(parsed.data.plz))) {
			return fail(400, { values: raw, errors: { plz: UNKNOWN_PLZ } });
		}
		await updateProfile(user.id, parsed.data);
		return redirect(303, safeRedirectTarget(event.url));
	}
};
