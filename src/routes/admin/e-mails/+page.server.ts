import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

// Old address of the setup page (#51), now Admin → Einrichtung.
export const load: PageServerLoad = () => redirect(301, '/admin/einrichtung');
