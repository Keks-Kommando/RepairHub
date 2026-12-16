import { describe, expect, it } from 'vitest';
import { repairerProfileSchema } from './repairer.ts';

const catA = '11111111-1111-4111-8111-111111111111';
const catB = '22222222-2222-4222-8222-222222222222';

const valid = {
	enabled: true,
	kind: 'private',
	companyName: '',
	vatId: '',
	description: 'Ich repariere seit 10 Jahren Fahrräder.',
	categoryIds: [catA],
	serviceRadiusKm: '25',
	handoverModes: ['dropoff']
};

const errorPaths = (input: object) => {
	const r = repairerProfileSchema.safeParse(input);
	return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
};

describe('repairerProfileSchema', () => {
	it('accepts a private repairer', () => {
		const r = repairerProfileSchema.parse(valid);
		expect(r.serviceRadiusKm).toBe(25);
		expect(r.vatId).toBe('');
	});

	it('needs a company name for a business, and normalises the USt-IdNr', () => {
		expect(errorPaths({ ...valid, kind: 'business' })).toEqual(['companyName']);
		const r = repairerProfileSchema.parse({
			...valid,
			kind: 'business',
			companyName: 'Rad & Tat GmbH',
			vatId: 'de 123 456 789'
		});
		expect(r.vatId).toBe('DE123456789');
	});

	it('rejects an invalid USt-IdNr', () => {
		expect(errorPaths({ ...valid, vatId: 'DE12345' })).toEqual(['vatId']);
	});

	it('needs categories and handover modes only while switched on', () => {
		const empty = { ...valid, categoryIds: [], handoverModes: [] };
		expect(errorPaths(empty).sort()).toEqual(['categoryIds', 'handoverModes']);
		expect(errorPaths({ ...empty, enabled: false })).toEqual([]);
	});

	it('removes duplicates', () => {
		const r = repairerProfileSchema.parse({
			...valid,
			categoryIds: [catA, catB, catA],
			handoverModes: ['dropoff', 'dropoff', 'onsite']
		});
		expect(r.categoryIds).toEqual([catA, catB]);
		expect(r.handoverModes).toEqual(['dropoff', 'onsite']);
	});

	it('checks the radius', () => {
		expect(
			repairerProfileSchema.parse({ ...valid, serviceRadiusKm: '' }).serviceRadiusKm
		).toBeNull();
		for (const km of ['0', '2.5', '9999', 'zehn']) {
			expect(errorPaths({ ...valid, serviceRadiusKm: km })).toEqual(['serviceRadiusKm']);
		}
	});
});
