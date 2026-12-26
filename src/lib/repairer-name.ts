/** The name a repairer is shown under on cards: the company name for businesses, else the person. */
export function repairerDisplayName(r: {
	kind: string | null;
	companyName: string | null;
	name: string;
}): string {
	const company = r.companyName?.trim();
	return r.kind === 'business' && company ? company : r.name;
}
