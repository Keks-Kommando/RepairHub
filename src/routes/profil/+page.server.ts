import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { fieldErrors } from '#lib/schemas/form.ts';
import { addressSchema } from '#lib/schemas/address.ts';
import { profileSchema } from '#lib/schemas/profile.ts';
import { getOwnAddresses, saveAddresses } from '#lib/server/addresses.ts';
import { repairerProfileSchema } from '#lib/schemas/repairer.ts';
import { getOwnRepairerProfile, saveRepairerProfile } from '#lib/server/repairers.ts';
import { listCategoryTree } from '#lib/server/requests.ts';
import { failOnDomainError } from '#lib/server/errors.ts';
import { lookupPlz, UNKNOWN_PLZ } from '#lib/server/geo.ts';
import { getOwnProfile, removeAvatar, setAvatar, updateProfile } from '#lib/server/profiles.ts';
import { loginUrl } from '#lib/server/redirect.ts';

export const load: PageServerLoad = async (event) => {
	const user = event.locals.user;
	if (!user) return redirect(302, loginUrl(event.url));
	const [profile, repairer, categories, addresses] = await Promise.all([
		getOwnProfile(user.id),
		getOwnRepairerProfile(user.id),
		listCategoryTree(),
		getOwnAddresses(user.id)
	]);
	if (!profile) error(404, 'Nicht gefunden');
	return { profile, repairer, categories, addresses };
};

export const actions: Actions = {
	profile: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const raw = {
			name: formData.get('name')?.toString() ?? '',
			plz: formData.get('plz')?.toString() ?? '',
			city: formData.get('city')?.toString() ?? '',
			bio: formData.get('bio')?.toString() ?? ''
		};
		const parsed = profileSchema.safeParse(raw);
		if (!parsed.success) return fail(400, { values: raw, errors: fieldErrors(parsed.error) });
		// The profile PLZ is the default starting point for distance search.
		if (parsed.data.plz && !(await lookupPlz(parsed.data.plz))) {
			return fail(400, { values: raw, errors: { plz: UNKNOWN_PLZ } });
		}

		await updateProfile(user.id, parsed.data);
		return { saved: 'profile' as const };
	},

	/** Private address and optional parcel address (#17, #45). */
	address: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const text = (name: string) => formData.get(name)?.toString() ?? '';
		const raw = {
			street: text('street'),
			houseNumber: text('houseNumber'),
			plz: text('plz'),
			city: text('city'),
			hasShipping: formData.get('hasShipping') === 'on',
			shippingStreet: text('shippingStreet'),
			shippingHouseNumber: text('shippingHouseNumber'),
			shippingPlz: text('shippingPlz'),
			shippingCity: text('shippingCity')
		};
		const parsed = addressSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { addressValues: raw, addressErrors: fieldErrors(parsed.error) });
		}
		for (const key of ['plz', 'shippingPlz'] as const) {
			const plz = parsed.data[key];
			if (plz && (key === 'plz' || parsed.data.hasShipping) && !(await lookupPlz(plz))) {
				return fail(400, { addressValues: raw, addressErrors: { [key]: UNKNOWN_PLZ } });
			}
		}
		await saveAddresses(user.id, parsed.data);
		return { saved: 'address' as const };
	},

	/** "Ich repariere auch" (#30). */
	repairer: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const formData = await event.request.formData();
		const text = (key: string) => formData.get(key)?.toString() ?? '';
		const raw = {
			enabled: formData.get('enabled') === 'on',
			kind: text('kind'),
			companyName: text('companyName'),
			vatId: text('vatId'),
			description: text('description'),
			categoryIds: formData.getAll('categoryIds').map(String),
			serviceRadiusKm: text('serviceRadiusKm'),
			handoverModes: formData.getAll('handoverModes').map(String)
		};
		const parsed = repairerProfileSchema.safeParse(raw);
		if (!parsed.success) {
			return fail(400, { repairerValues: raw, repairerErrors: fieldErrors(parsed.error) });
		}
		await saveRepairerProfile(user.id, parsed.data);
		return { saved: 'repairer' as const };
	},

	avatar: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));

		const file = (await event.request.formData()).get('avatar');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { message: 'Bitte ein Bild auswählen.' });
		}
		try {
			await setAvatar(user.id, file);
		} catch (e) {
			return failOnDomainError(e);
		}
		return { saved: 'avatar' as const };
	},

	removeAvatar: async (event) => {
		const user = event.locals.user;
		if (!user) return redirect(302, loginUrl(event.url));
		await removeAvatar(user.id);
		return { saved: 'avatar' as const };
	}
};
