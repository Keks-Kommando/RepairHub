// Demo data for the presentation (#61): a small, believable marketplace around Traunstein and the
// Chiemgau. All names are invented. Pictures are self-made illustrations in static/demo/
// (scripts/demo-images.mjs); `photos` and `avatar` name those files without `.webp`.
// Times are relative to the moment the demo is created, so it always looks recent.

type Mode = 'shipping' | 'dropoff' | 'onsite';
type Timeframe = 'flexible' | 'within_week' | 'urgent';

export type DemoPerson = {
	key: string;
	name: string;
	plz: string;
	bio?: string;
	avatar?: string;
	/** Account age in days. */
	since: number;
};

export type DemoRepairer = DemoPerson & {
	kind: 'private' | 'business';
	companyName?: string;
	description: string;
	categories: string[];
	radiusKm: number;
	modes: Mode[];
};

export type DemoListing = {
	key: string;
	repairer: string;
	category: string;
	title: string;
	description: string;
	priceFromCents: number | null;
	modes: Mode[];
	photos: string[];
	ageDays: number;
};

export type DemoQuote = {
	repairer: string;
	priceCents: number;
	days: number;
	mode: Mode;
	message: string;
	partsNote?: string;
	returnShipping?: boolean;
	/** Hours after the request was posted. */
	afterHours: number;
};

/** `c` = customer, `r` = repairer; hours after the request was posted. */
export type DemoMessage = [from: 'c' | 'r', afterHours: number, body: string];

export type DemoOrder = {
	/** Index into `quotes` of the accepted quote. */
	quote: number;
	status: 'paid' | 'in_progress' | 'repaired' | 'completed' | 'disputed';
	/** Days ago it was paid; later steps follow a day or two apart. */
	paidDaysAgo: number;
	outboundTracking?: string;
	returnTracking?: string;
	reviews?: {
		customer: [rating: number, text: string];
		repairer: [rating: number, text: string];
	};
	dispute?: {
		reason: 'not_repaired' | 'damaged' | 'not_returned' | 'not_as_agreed' | 'other';
		details: string;
		repairerStatement: string;
	};
};

export type DemoRequest = {
	key: string;
	customer: string;
	category: string;
	title: string;
	description: string;
	brand?: string;
	model?: string;
	budgetCents?: number;
	timeframe: Timeframe;
	modes: Mode[];
	plz: string;
	photos: string[];
	ageDays: number;
	quotes: DemoQuote[];
	/** Chat per repairer key. */
	chats?: Record<string, DemoMessage[]>;
	order?: DemoOrder;
	/** Sent from this listing to its repairer only (#35). */
	directFrom?: string;
};

/** Every photo in static/demo/ (not the avatars) is this size, see scripts/demo-images.mjs. */
export const DEMO_PHOTO_SIZE = { width: 800, height: 600 };

export const DEMO_ID_PREFIX = 'demo-';
export const DEMO_EMAIL_DOMAIN = 'demo.repairhub.invalid';

export const CUSTOMERS: DemoPerson[] = [
	{
		key: 'lena-hofmann',
		name: 'Lena Hofmann',
		plz: '83278',
		avatar: 'avatar-lena',
		bio: 'Studiere in Rosenheim, wohne in Traunstein. Repariere lieber, als neu zu kaufen.',
		since: 140
	},
	{
		key: 'maximilian-stadler',
		name: 'Maximilian Stadler',
		plz: '83324',
		avatar: 'avatar-max',
		bio: 'Im Sommer auf dem Rad, im Winter auf der Loipe.',
		since: 95
	},
	{
		key: 'katharina-zeller',
		name: 'Katharina Zeller',
		plz: '83334',
		avatar: 'avatar-katharina',
		since: 120
	},
	{
		key: 'paul-reiter',
		name: 'Paul Reiter',
		plz: '83209',
		avatar: 'avatar-paul',
		bio: 'Hobbyfotograf am Chiemsee.',
		since: 80
	},
	{
		key: 'sophie-brunner',
		name: 'Sophie Brunner',
		plz: '83301',
		avatar: 'avatar-sophie',
		since: 60
	},
	{
		key: 'tobias-aigner',
		name: 'Tobias Aigner',
		plz: '83346',
		avatar: 'avatar-tobias',
		since: 110
	},
	{ key: 'marlene-fuchs', name: 'Marlene Fuchs', plz: '83329', since: 70 },
	{ key: 'johannes-pichler', name: 'Johannes Pichler', plz: '83022', since: 50 }
];

export const REPAIRERS: DemoRepairer[] = [
	{
		key: 'chiemgau-elektronik',
		name: 'Stefan Maurer',
		plz: '83278',
		avatar: 'avatar-chiemgau-elektronik',
		since: 200,
		kind: 'business',
		companyName: 'Chiemgau Elektronik-Service',
		description:
			'Meisterbetrieb für Smartphones, Tablets, Laptops und Konsolen in der Traunsteiner Innenstadt. Displays, Akkus und Ladebuchsen tauschen wir meist am selben Tag, Ersatzteile haben wir für die gängigen Modelle auf Lager. 12 Monate Gewährleistung auf jede Reparatur.',
		categories: ['smartphone', 'tablet', 'laptop-pc', 'konsole'],
		radiusKm: 30,
		modes: ['shipping', 'dropoff']
	},
	{
		key: 'radwerk-siegsdorf',
		name: 'Andreas Kreuzer',
		plz: '83313',
		avatar: 'avatar-radwerk',
		since: 180,
		kind: 'business',
		companyName: 'Radwerk Siegsdorf',
		description:
			'Fahrrad- und E-Bike-Werkstatt seit 2011. Inspektion, Schaltung, Bremsen, Laufräder einspeichen und zentrieren, Diagnose für Bosch- und Shimano-Antriebe. Kleinere Reparaturen machen wir auch vor Ort bei dir.',
		categories: ['fahrrad', 'e-bike-e-scooter'],
		radiusKm: 20,
		modes: ['dropoff', 'onsite']
	},
	{
		key: 'theresa-gruber',
		name: 'Theresa Gruber',
		plz: '83324',
		avatar: 'avatar-theresa',
		since: 160,
		kind: 'private',
		description:
			'Gelernte Maßschneiderin, nähe heute nebenbei von zu Hause aus. Reißverschlüsse, Flicken, Kürzen, Taschen und Rucksäcke. Outdoorjacken und Lederwaren mache ich besonders gern.',
		categories: ['kleidung', 'taschen', 'schuhe'],
		radiusKm: 15,
		modes: ['shipping', 'dropoff']
	},
	{
		key: 'florian-kastner',
		name: 'Florian Kastner',
		plz: '83209',
		avatar: 'avatar-florian',
		since: 130,
		kind: 'private',
		description:
			'Elektroniker im Ruhestand. Ich repariere Kaffeevollautomaten, Küchengeräte, Staubsauger und Waschmaschinen, bei großen Geräten auch bei dir zu Hause rund um den Chiemsee.',
		categories: ['kaffeemaschine', 'kuechengeraete', 'staubsauger', 'waschmaschine-trockner'],
		radiusKm: 25,
		modes: ['dropoff', 'onsite']
	},
	{
		key: 'jakob-wimmer',
		name: 'Jakob Wimmer',
		plz: '83224',
		avatar: 'avatar-jakob',
		since: 150,
		kind: 'private',
		description:
			'Schreiner mit eigener kleiner Werkstatt in Grassau. Stühle leimen, Schubladen richten, Oberflächen auffrischen. Gitarren und andere Holzinstrumente richte ich auch ein.',
		categories: ['moebel-holz', 'musikinstrumente'],
		radiusKm: 30,
		modes: ['dropoff', 'onsite']
	},
	{
		key: 'elias-maier',
		name: 'Elias Maier',
		plz: '83301',
		avatar: 'avatar-elias',
		since: 90,
		kind: 'private',
		description:
			'Student der Elektrotechnik. HiFi, Plattenspieler, Kopfhörer und Kameras sind mein Hobby. Ich messe vorher durch und sage dir ehrlich, ob sich die Reparatur lohnt.',
		categories: ['audio-hifi', 'kamera', 'sonstige-elektronik'],
		radiusKm: 20,
		modes: ['shipping', 'dropoff']
	}
];

export const LISTINGS: DemoListing[] = [
	{
		key: 'display-smartphone',
		repairer: 'chiemgau-elektronik',
		category: 'smartphone',
		title: 'Displaytausch für iPhone und Samsung',
		description:
			'Gesprungenes oder flackerndes Display? Wir tauschen es mit Qualitätsteilen, meist innerhalb von zwei Stunden. Daten bleiben auf dem Gerät. Der Preis hängt vom Modell ab, schreib uns einfach eine Anfrage mit Marke und Modell.',
		priceFromCents: 69_00,
		modes: ['shipping', 'dropoff'],
		photos: ['phone-repaired', 'workshop'],
		ageDays: 90
	},
	{
		key: 'akku-laptop',
		repairer: 'chiemgau-elektronik',
		category: 'laptop-pc',
		title: 'Akkutausch und Reinigung für Laptops',
		description:
			'Neuer Akku, Lüfter reinigen, Wärmeleitpaste erneuern: danach läuft der Laptop wieder kühl und leise. Für die meisten Lenovo-, HP-, Dell- und Apple-Modelle.',
		priceFromCents: 59_00,
		modes: ['shipping', 'dropoff'],
		photos: ['laptop-bench'],
		ageDays: 60
	},
	{
		key: 'inspektion-fahrrad',
		repairer: 'radwerk-siegsdorf',
		category: 'fahrrad',
		title: 'Fahrrad-Inspektion komplett',
		description:
			'Schaltung und Bremsen einstellen, Kette prüfen und ölen, Laufräder zentrieren, alle Schrauben nachziehen. Verschleißteile nur nach Rücksprache.',
		priceFromCents: 49_00,
		modes: ['dropoff', 'onsite'],
		photos: ['bike-workshop', 'bike-detail'],
		ageDays: 120
	},
	{
		key: 'diagnose-ebike',
		repairer: 'radwerk-siegsdorf',
		category: 'e-bike-e-scooter',
		title: 'E-Bike-Diagnose mit Fehlerspeicher',
		description:
			'Wir lesen den Fehlerspeicher von Bosch- und Shimano-Systemen aus, prüfen Akku und Motor und spielen Updates auf. Die Diagnose wird bei einer Reparatur verrechnet.',
		priceFromCents: 35_00,
		modes: ['dropoff'],
		photos: ['ebike', 'ebike-display'],
		ageDays: 75
	},
	{
		key: 'reissverschluss',
		repairer: 'theresa-gruber',
		category: 'kleidung',
		title: 'Reißverschluss tauschen (Jacken, Taschen, Rucksäcke)',
		description:
			'Ich tausche kaputte Reißverschlüsse an Jacken, Taschen und Rucksäcken, auch an Outdoor- und Skibekleidung. Schieber allein geht oft noch günstiger.',
		priceFromCents: 18_00,
		modes: ['shipping', 'dropoff'],
		photos: ['jacket-detail', 'backpack'],
		ageDays: 100
	},
	{
		key: 'flicken-kuerzen',
		repairer: 'theresa-gruber',
		category: 'kleidung',
		title: 'Hosen kürzen, flicken und stopfen',
		description:
			'Löcher und Risse unauffällig flicken, Hosen kürzen mit Originalsaum. Bei Jeans gern auch sichtbar mit Kontrastfaden.',
		priceFromCents: 12_00,
		modes: ['shipping', 'dropoff'],
		photos: ['jeans'],
		ageDays: 45
	},
	{
		key: 'kaffeevollautomat',
		repairer: 'florian-kastner',
		category: 'kaffeemaschine',
		title: 'Kaffeevollautomat: Wartung und Entkalkung',
		description:
			'Brühgruppe reinigen und fetten, Dichtungen tauschen, gründlich entkalken. Für De’Longhi, Siemens, Jura und Saeco. Auf Wunsch hole ich das Gerät rund um den Chiemsee ab.',
		priceFromCents: 49_00,
		modes: ['dropoff', 'onsite'],
		photos: ['coffee-workshop', 'coffee-detail'],
		ageDays: 80
	},
	{
		key: 'moebel-aufarbeiten',
		repairer: 'jakob-wimmer',
		category: 'moebel-holz',
		title: 'Stühle leimen und Möbel aufarbeiten',
		description:
			'Wackelige Stühle neu verleimen, Schubladenführungen richten, Kratzer und Wasserflecken ausbessern. Preis nach Aufwand, ich schaue mir das Stück gern vorher an.',
		priceFromCents: null,
		modes: ['dropoff', 'onsite'],
		photos: ['chair-workshop', 'dresser'],
		ageDays: 110
	},
	{
		key: 'plattenspieler',
		repairer: 'elias-maier',
		category: 'audio-hifi',
		title: 'Plattenspieler- und Verstärker-Service',
		description:
			'Riemen tauschen, Drehzahl einstellen, Tonabnehmer justieren, Potis reinigen. Ich messe vorher durch und schicke dir ein kurzes Protokoll.',
		priceFromCents: 40_00,
		modes: ['shipping', 'dropoff'],
		photos: ['turntable-workshop'],
		ageDays: 50
	}
];

export const REQUESTS: DemoRequest[] = [
	// --- Open requests, with and without quotes ---------------------------------------------
	{
		key: 'iphone-display',
		customer: 'lena-hofmann',
		category: 'smartphone',
		title: 'iPhone 12: Display gesprungen',
		description:
			'Ist mir beim Skifahren aus der Jackentasche gefallen. Oben links ist das Glas gesplittert, Touch funktioniert noch überall. Face ID geht auch noch. Hätte es gern bis zum Wochenende wieder.',
		brand: 'Apple',
		model: 'iPhone 12',
		budgetCents: 120_00,
		timeframe: 'within_week',
		modes: ['shipping', 'dropoff'],
		plz: '83278',
		photos: ['phone-cracked', 'phone-cracked-detail'],
		ageDays: 1,
		quotes: [
			{
				repairer: 'chiemgau-elektronik',
				priceCents: 99_00,
				days: 1,
				mode: 'dropoff',
				message:
					'Servus, das Display haben wir auf Lager. Wenn du vormittags vorbeikommst, ist es am Nachmittag fertig. 12 Monate Gewährleistung.',
				partsNote: 'Ersatzdisplay in OEM-Qualität',
				afterHours: 3
			},
			{
				repairer: 'elias-maier',
				priceCents: 85_00,
				days: 4,
				mode: 'shipping',
				message:
					'Ich kann dir das per Versand machen. Teil bestelle ich nach Zusage, Rückversand ist im Preis drin.',
				returnShipping: true,
				afterHours: 9
			}
		],
		chats: {
			'chiemgau-elektronik': [
				['c', 5, 'Hallo! Geht das auch am Samstagvormittag?'],
				['r', 6, 'Ja, samstags haben wir bis 13 Uhr offen. Bring es einfach vorbei.'],
				['c', 7, 'Super, danke. Ich überlege noch kurz und melde mich.']
			]
		}
	},
	{
		key: 'laptop-heiss',
		customer: 'johannes-pichler',
		category: 'laptop-pc',
		title: 'Laptop wird heiß und schaltet sich ab',
		description:
			'Mein ThinkPad läuft seit ein paar Wochen nach 20 Minuten mit voller Lüfterstufe und geht dann einfach aus. Ich vermute Staub im Lüfter. Brauche ihn fürs Studium, Daten sollen bleiben.',
		brand: 'Lenovo',
		model: 'ThinkPad T480',
		budgetCents: 80_00,
		timeframe: 'urgent',
		modes: ['shipping', 'dropoff'],
		plz: '83022',
		photos: ['laptop'],
		ageDays: 2,
		quotes: [
			{
				repairer: 'chiemgau-elektronik',
				priceCents: 59_00,
				days: 2,
				mode: 'shipping',
				message:
					'Klingt nach Lüfter und alter Wärmeleitpaste. Reinigung und neue Paste für 59 €, falls der Lüfter selbst hin ist, melde ich mich vorher.',
				returnShipping: true,
				afterHours: 4
			}
		]
	},
	{
		key: 'rad-acht',
		customer: 'maximilian-stadler',
		category: 'fahrrad',
		title: 'Hinterrad eiert, Schaltung springt',
		description:
			'Das Hinterrad schleift bei jeder Umdrehung an der Bremse, ein paar Speichen sind locker. Außerdem springt die Kette auf den kleinen Ritzeln. Trekkingrad, ca. 6 Jahre alt.',
		brand: 'Cube',
		model: 'Touring',
		budgetCents: 70_00,
		timeframe: 'flexible',
		modes: ['dropoff', 'onsite'],
		plz: '83324',
		photos: ['bike', 'bike-detail'],
		ageDays: 3,
		quotes: [
			{
				repairer: 'radwerk-siegsdorf',
				priceCents: 45_00,
				days: 3,
				mode: 'dropoff',
				message:
					'Laufrad zentrieren und Schaltung einstellen bekommen wir hin. Wenn die Kette zu lang ist, tauschen wir sie für 25 € extra, aber nur nach Rücksprache.',
				afterHours: 6
			}
		]
	},
	{
		key: 'vollautomat-tropft',
		customer: 'paul-reiter',
		category: 'kaffeemaschine',
		title: 'Kaffeevollautomat tropft unten raus',
		description:
			'Seit ein paar Tagen steht nach jedem Kaffee eine kleine Pfütze unter der Maschine. Entkalkt habe ich vor zwei Wochen. Die Brühgruppe lässt sich normal herausnehmen.',
		brand: 'De’Longhi',
		model: 'Magnifica S',
		timeframe: 'within_week',
		modes: ['dropoff', 'onsite'],
		plz: '83209',
		photos: ['coffee', 'coffee-detail'],
		ageDays: 2,
		quotes: [
			{
				repairer: 'florian-kastner',
				priceCents: 65_00,
				days: 2,
				mode: 'onsite',
				message:
					'Das ist bei der Magnifica fast immer eine Dichtung an der Brühgruppe oder am Wassertank. Ich komme mit den Teilen vorbei, wir wohnen ja beide in Prien.',
				partsNote: 'Dichtungssatz Brühgruppe',
				afterHours: 2
			}
		],
		chats: {
			'florian-kastner': [
				['c', 3, 'Danke für das schnelle Angebot! Wie lange dauert das bei mir vor Ort?'],
				['r', 4, 'Rechne mit einer knappen Stunde, inklusive Probebezug.']
			]
		}
	},
	{
		key: 'skijacke-zipper',
		customer: 'katharina-zeller',
		category: 'kleidung',
		title: 'Reißverschluss an der Skijacke kaputt',
		description:
			'Der Schieber ist ausgerissen, die Zähne sind noch in Ordnung. Die Jacke ist erst zwei Winter alt und sonst tadellos. Ich hätte sie gern vor den Ferien wieder.',
		brand: 'Ortovox',
		budgetCents: 40_00,
		timeframe: 'within_week',
		modes: ['shipping', 'dropoff'],
		plz: '83334',
		photos: ['jacket', 'jacket-detail'],
		ageDays: 1,
		quotes: [
			{
				repairer: 'theresa-gruber',
				priceCents: 28_00,
				days: 3,
				mode: 'dropoff',
				message:
					'Wenn nur der Schieber kaputt ist, tausche ich nur den, das hält genauso gut. Von Inzell nach Ruhpolding ist es ja nicht weit.',
				afterHours: 5
			}
		]
	},
	{
		key: 'eichentisch',
		customer: 'tobias-aigner',
		category: 'moebel-holz',
		title: 'Esstisch aus Eiche: ein Bein wackelt',
		description:
			'Massiver Esstisch vom Großvater, ein Bein hat sich an der Zarge gelöst. Es knarzt bei jeder Bewegung. Transport ist schwierig, eine Reparatur bei uns wäre ideal.',
		timeframe: 'flexible',
		modes: ['onsite'],
		plz: '83346',
		photos: ['chair'],
		ageDays: 4,
		quotes: [
			{
				repairer: 'jakob-wimmer',
				priceCents: 90_00,
				days: 1,
				mode: 'onsite',
				message:
					'Das lässt sich meist vor Ort neu verleimen und mit einem Holzdübel sichern. Danach muss der Tisch einen Tag stehen bleiben.',
				afterHours: 20
			}
		]
	},
	{
		key: 'bergschuhe',
		customer: 'marlene-fuchs',
		category: 'schuhe',
		title: 'Bergschuhe: Sohle löst sich vorne',
		description:
			'Bei beiden Bergschuhen löst sich die Sohle an der Spitze. Das Leder ist noch super, deshalb würde ich sie gern neu besohlen lassen statt wegwerfen.',
		brand: 'Meindl',
		model: 'Borneo',
		budgetCents: 90_00,
		timeframe: 'flexible',
		modes: ['shipping'],
		plz: '83329',
		photos: ['boots', 'boots-detail'],
		ageDays: 0,
		quotes: []
	},
	{
		key: 'ebike-akku',
		customer: 'sophie-brunner',
		category: 'e-bike-e-scooter',
		title: 'E-Bike: Motor setzt immer wieder aus',
		description:
			'Bei Unebenheiten schaltet sich die Unterstützung kurz ab, das Display zeigt dann kurz einen Fehler. Akku ist voll geladen. Fahre damit täglich zur Arbeit nach Traunstein.',
		brand: 'Bosch',
		model: 'Active Line Plus',
		budgetCents: 150_00,
		timeframe: 'urgent',
		modes: ['dropoff', 'onsite'],
		plz: '83301',
		photos: ['ebike', 'ebike-display'],
		ageDays: 1,
		quotes: [
			{
				repairer: 'radwerk-siegsdorf',
				priceCents: 35_00,
				days: 1,
				mode: 'dropoff',
				message:
					'Klingt nach einem Wackelkontakt am Akku oder am Displaystecker. Diagnose für 35 €, die Reparatur selbst meist danach direkt. Wird verrechnet.',
				afterHours: 2
			}
		]
	},
	{
		key: 'plattenspieler-leiert',
		customer: 'johannes-pichler',
		category: 'audio-hifi',
		title: 'Plattenspieler leiert',
		description:
			'Der Plattenspieler meiner Eltern läuft hörbar ungleichmäßig, besonders am Anfang der Platte. Ich vermute den Riemen.',
		brand: 'Dual',
		model: 'CS 505',
		timeframe: 'flexible',
		modes: ['shipping', 'dropoff'],
		plz: '83022',
		photos: ['turntable'],
		ageDays: 5,
		quotes: [
			{
				repairer: 'elias-maier',
				priceCents: 45_00,
				days: 5,
				mode: 'shipping',
				message:
					'Beim CS 505 ist es fast immer der Riemen. Neuer Riemen, Drehzahl einstellen und Tonarm prüfen für 45 €, Rückversand gut verpackt inklusive.',
				returnShipping: true,
				afterHours: 10
			}
		]
	},
	{
		key: 'gitarre-steg',
		customer: 'lena-hofmann',
		category: 'musikinstrumente',
		title: 'Westerngitarre: Steg löst sich',
		description:
			'An meiner Westerngitarre hebt sich der Steg hinten leicht an, man sieht schon einen Spalt. Ich habe die Saiten erst mal entspannt.',
		brand: 'Yamaha',
		model: 'FG830',
		timeframe: 'flexible',
		modes: ['dropoff'],
		plz: '83278',
		photos: ['guitar'],
		ageDays: 6,
		quotes: []
	},
	{
		key: 'waschmaschine-schleudert',
		customer: 'tobias-aigner',
		category: 'waschmaschine-trockner',
		title: 'Waschmaschine schleudert nicht mehr',
		description:
			'Wäscht normal, aber am Ende schleudert sie nicht und die Wäsche ist klatschnass. Flusensieb ist sauber, Fehlercode zeigt sie keinen.',
		brand: 'Bosch',
		model: 'Serie 6',
		budgetCents: 120_00,
		timeframe: 'within_week',
		modes: ['onsite'],
		plz: '83346',
		photos: ['washer'],
		ageDays: 3,
		quotes: [
			{
				repairer: 'florian-kastner',
				priceCents: 89_00,
				days: 2,
				mode: 'onsite',
				message:
					'Oft sind es die Kohlebürsten oder der Unwuchtsensor. Ich bringe beides mit; falls es der Motor selbst ist, sage ich dir vorher Bescheid.',
				afterHours: 7
			}
		]
	},
	{
		key: 'armbanduhr',
		customer: 'marlene-fuchs',
		category: 'schmuck-uhren',
		title: 'Automatikuhr bleibt stehen, Glas zerkratzt',
		description:
			'Die Uhr bleibt nach ein paar Stunden stehen, auch wenn ich sie trage. Das Glas hat einen deutlichen Kratzer. Erbstück, deshalb wäre mir eine sorgfältige Reparatur wichtig.',
		brand: 'Seiko',
		model: 'SNK809',
		timeframe: 'flexible',
		modes: ['shipping', 'dropoff'],
		plz: '83329',
		photos: ['watch', 'watch-detail'],
		ageDays: 2,
		quotes: []
	},

	// --- Direct request from a listing (#35) --------------------------------------------------
	{
		key: 'rucksack-direkt',
		customer: 'tobias-aigner',
		category: 'taschen',
		title: 'Reißverschluss am Wanderrucksack',
		description:
			'Hallo Theresa, am Hauptfach meines Rucksacks greift der Reißverschluss nicht mehr, er geht hinter dem Schieber wieder auf. Kannst du den tauschen?',
		brand: 'Deuter',
		model: 'Futura 30',
		budgetCents: 35_00,
		timeframe: 'flexible',
		modes: ['shipping', 'dropoff'],
		plz: '83346',
		photos: ['backpack'],
		ageDays: 1,
		directFrom: 'reissverschluss',
		quotes: [
			{
				repairer: 'theresa-gruber',
				priceCents: 32_00,
				days: 4,
				mode: 'dropoff',
				message:
					'Hallo Tobias, das mache ich gern. Ich tausche den ganzen Reißverschluss am Hauptfach, dann hast du Ruhe.',
				afterHours: 4
			}
		],
		chats: {
			'theresa-gruber': [
				[
					'r',
					4,
					'Hast du ein Foto vom Schieber von innen? Dann weiß ich, welche Größe ich brauche.'
				],
				['c', 6, 'Mache ich heute Abend, danke!']
			]
		}
	},

	// --- Orders in every state ---------------------------------------------------------------
	{
		key: 'controller-drift',
		customer: 'maximilian-stadler',
		category: 'konsole',
		title: 'PS5-Controller: linker Stick driftet',
		description:
			'Die Figur läuft ohne mein Zutun nach links. Kalibrieren und Zurücksetzen hat nichts gebracht.',
		brand: 'Sony',
		model: 'DualSense',
		budgetCents: 45_00,
		timeframe: 'flexible',
		modes: ['shipping', 'dropoff'],
		plz: '83324',
		photos: ['controller'],
		ageDays: 4,
		quotes: [
			{
				repairer: 'chiemgau-elektronik',
				priceCents: 39_00,
				days: 2,
				mode: 'shipping',
				message:
					'Wir tauschen das Stick-Modul gegen ein Hall-Effekt-Modul, dann driftet da nichts mehr. Rückversand inklusive.',
				returnShipping: true,
				afterHours: 5
			}
		],
		chats: {
			'chiemgau-elektronik': [
				['c', 75, 'Ist bezahlt! An welche Adresse schicke ich ihn?'],
				['r', 76, 'Die Adresse siehst du jetzt im Auftrag. Bitte gut gepolstert verschicken.']
			]
		},
		order: { quote: 0, status: 'paid', paidDaysAgo: 1 }
	},
	{
		key: 'ipad-ladebuchse',
		customer: 'sophie-brunner',
		category: 'tablet',
		title: 'iPad lädt nur noch mit festgehaltenem Kabel',
		description:
			'Das Kabel muss ich in einem bestimmten Winkel halten, sonst lädt es nicht. Mit anderen Kabeln das gleiche.',
		brand: 'Apple',
		model: 'iPad 9',
		timeframe: 'within_week',
		modes: ['dropoff'],
		plz: '83301',
		photos: ['tablet'],
		ageDays: 6,
		quotes: [
			{
				repairer: 'chiemgau-elektronik',
				priceCents: 79_00,
				days: 2,
				mode: 'dropoff',
				message:
					'Oft reicht eine Reinigung der Buchse, sonst tauschen wir sie. Festpreis 79 €, auch wenn nur gereinigt werden muss, ziehen wir das natürlich ab.',
				afterHours: 2
			},
			{
				repairer: 'elias-maier',
				priceCents: 70_00,
				days: 5,
				mode: 'dropoff',
				message: 'Kann ich nächste Woche machen.',
				afterHours: 20
			}
		],
		chats: {
			'chiemgau-elektronik': [
				['c', 52, 'Habe es heute Vormittag abgegeben.'],
				['r', 75, 'Buchse war leider durch, wir tauschen sie. Morgen ist es fertig.']
			]
		},
		order: { quote: 0, status: 'in_progress', paidDaysAgo: 4 }
	},
	{
		key: 'kamera-objektiv',
		customer: 'paul-reiter',
		category: 'kamera',
		title: 'Kompaktkamera: Objektiv fährt nicht aus',
		description:
			'Beim Einschalten kommt „Objektivfehler“, das Objektiv ruckelt kurz und bleibt dann stecken. Wahrscheinlich Sand vom Chiemsee-Ufer.',
		brand: 'Canon',
		model: 'PowerShot G7 X',
		budgetCents: 120_00,
		timeframe: 'flexible',
		modes: ['shipping'],
		plz: '83209',
		photos: ['camera'],
		ageDays: 14,
		quotes: [
			{
				repairer: 'elias-maier',
				priceCents: 95_00,
				days: 6,
				mode: 'shipping',
				message:
					'Sand im Tubus kann ich meistens mit Zerlegen und Reinigen beheben. Falls ein Zahnrad gebrochen ist, melde ich mich vorher.',
				returnShipping: true,
				afterHours: 12
			}
		],
		chats: {
			'elias-maier': [
				['c', 60, 'Paket ist unterwegs, Sendungsnummer steht im Auftrag.'],
				['r', 150, 'Angekommen. Es war tatsächlich Sand, alles gereinigt und getestet.'],
				['r', 290, 'Ist wieder auf dem Weg zu dir, gut gepolstert.'],
				['c', 295, 'Wow, schnell! Danke dir.']
			]
		},
		order: {
			quote: 0,
			status: 'repaired',
			paidDaysAgo: 11,
			outboundTracking: '00340434161094042557',
			returnTracking: '00340434161094093871'
		}
	},
	{
		key: 'staubsauger-aus',
		customer: 'katharina-zeller',
		category: 'staubsauger',
		title: 'Akkusauger geht nach einer Minute aus',
		description: 'Saugt kurz, dann pulsiert er und geht aus. Filter sind frisch gewaschen.',
		brand: 'Dyson',
		model: 'V10',
		timeframe: 'within_week',
		modes: ['dropoff', 'onsite'],
		plz: '83334',
		photos: ['vacuum'],
		ageDays: 21,
		quotes: [
			{
				repairer: 'florian-kastner',
				priceCents: 59_00,
				days: 3,
				mode: 'dropoff',
				message: 'Das ist meistens der Akku. Neuer Akku inklusive Einbau für 59 €.',
				partsNote: 'Ersatzakku 4000 mAh',
				afterHours: 6
			}
		],
		chats: {
			'florian-kastner': [
				['r', 150, 'Akku ist getauscht, du kannst ihn abholen.'],
				['c', 230, 'Leider geht er nach zwei Tagen wieder genauso aus wie vorher.'],
				['r', 245, 'Das tut mir leid. Bring ihn bitte nochmal vorbei, ich schaue ihn mir an.']
			]
		},
		order: {
			quote: 0,
			status: 'disputed',
			paidDaysAgo: 18,
			dispute: {
				reason: 'not_repaired',
				details:
					'Nach dem Akkutausch ging der Sauger zwei Tage, jetzt schaltet er wieder nach einer Minute ab. Für mich ist der Fehler nicht behoben.',
				repairerStatement:
					'Der Akku war nachweislich defekt und ist getauscht. Möglicherweise ist zusätzlich der Motor betroffen; das schaue ich mir gern ohne weitere Kosten an.'
			}
		}
	},

	// --- Completed orders with reviews on both sides --------------------------------------
	{
		key: 'bremsen-quietschen',
		customer: 'katharina-zeller',
		category: 'fahrrad',
		title: 'Scheibenbremsen quietschen und ziehen schlecht',
		description: 'Vorne und hinten quietscht es laut, die Bremswirkung ist deutlich schwächer.',
		brand: 'Shimano',
		model: 'MT200',
		timeframe: 'within_week',
		modes: ['dropoff'],
		plz: '83334',
		photos: ['bike-detail'],
		ageDays: 40,
		quotes: [
			{
				repairer: 'radwerk-siegsdorf',
				priceCents: 55_00,
				days: 2,
				mode: 'dropoff',
				message:
					'Neue Beläge vorne und hinten, Scheiben reinigen, entlüften falls nötig. 55 € inklusive Teile.',
				afterHours: 3
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 37,
			reviews: {
				customer: [
					5,
					'Super schnell und freundlich, Bremsen sind wie neu. Hat mir sogar noch die Schaltung nachgestellt.'
				],
				repairer: [5, 'Pünktlich abgeholt, unkomplizierte Kommunikation. Gern wieder!']
			}
		}
	},
	{
		key: 'jeans-flicken',
		customer: 'lena-hofmann',
		category: 'kleidung',
		title: 'Lieblingsjeans am Knie gerissen',
		description: 'Riss am linken Knie, ca. 6 cm. Gern unauffällig flicken.',
		timeframe: 'flexible',
		modes: ['shipping', 'dropoff'],
		plz: '83278',
		photos: ['jeans'],
		ageDays: 30,
		quotes: [
			{
				repairer: 'theresa-gruber',
				priceCents: 24_00,
				days: 4,
				mode: 'shipping',
				message:
					'Ich setze von innen einen Flicken und stopfe von außen im Jeansblau, das sieht man kaum.',
				returnShipping: true,
				afterHours: 8
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 28,
			outboundTracking: '00340434161094011122',
			returnTracking: '00340434161094022233',
			reviews: {
				customer: [5, 'Man sieht den Riss wirklich nicht mehr. Toll verpackt zurückgeschickt.'],
				repairer: [5, 'Sehr nette Kundin, alles reibungslos.']
			}
		}
	},
	{
		key: 'galaxy-akku',
		customer: 'tobias-aigner',
		category: 'smartphone',
		title: 'Galaxy S21: Akku hält keinen halben Tag',
		description: 'Nach vier Stunden ist der Akku leer. Akkuzustand laut App 71 %.',
		brand: 'Samsung',
		model: 'Galaxy S21',
		timeframe: 'within_week',
		modes: ['dropoff'],
		plz: '83346',
		photos: ['phone-repaired'],
		ageDays: 35,
		quotes: [
			{
				repairer: 'chiemgau-elektronik',
				priceCents: 79_00,
				days: 1,
				mode: 'dropoff',
				message: 'Akku ist lagernd, Tausch dauert etwa eine Stunde.',
				afterHours: 2
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 33,
			reviews: {
				customer: [
					4,
					'Schnell erledigt und fair im Preis. Musste etwas warten, weil viel los war, aber alles bestens.'
				],
				repairer: [5, 'Gerät pünktlich gebracht, danke!']
			}
		}
	},
	{
		key: 'siebtraeger-dichtung',
		customer: 'marlene-fuchs',
		category: 'kaffeemaschine',
		title: 'Siebträger tropft am Rand',
		description:
			'Beim Bezug läuft Wasser seitlich am Siebträger vorbei. Die Dichtung ist wohl hart.',
		brand: 'Gaggia',
		model: 'Classic',
		timeframe: 'flexible',
		modes: ['dropoff', 'onsite'],
		plz: '83329',
		photos: ['coffee'],
		ageDays: 26,
		quotes: [
			{
				repairer: 'florian-kastner',
				priceCents: 45_00,
				days: 2,
				mode: 'dropoff',
				message:
					'Neue Brühgruppendichtung und Duschsieb, dazu einmal entkalken. 45 € inklusive Teile.',
				afterHours: 5
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 23,
			reviews: {
				customer: [5, 'Sehr kompetent, hat mir auch erklärt, wie ich die Maschine besser pflege.'],
				repairer: [5, 'Gern wieder, sehr angenehm.']
			}
		}
	},
	{
		key: 'kommode-schublade',
		customer: 'johannes-pichler',
		category: 'moebel-holz',
		title: 'Alte Kommode: Schublade klemmt',
		description:
			'Die unterste Schublade lässt sich nur mit Gewalt öffnen, die Holzführung ist ausgeleiert.',
		timeframe: 'flexible',
		modes: ['dropoff', 'onsite'],
		plz: '83022',
		photos: ['dresser'],
		ageDays: 45,
		quotes: [
			{
				repairer: 'jakob-wimmer',
				priceCents: 120_00,
				days: 5,
				mode: 'dropoff',
				message:
					'Ich ersetze die Laufleisten aus Buche und wachse sie, dann läuft die Schublade wieder leicht.',
				afterHours: 24
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 41,
			reviews: {
				customer: [5, 'Handwerklich top, man sieht der Kommode die Reparatur nicht an.'],
				repairer: [5, 'Sehr schönes Stück, hat Freude gemacht.']
			}
		}
	},
	{
		key: 'kopfhoerer-rechts',
		customer: 'sophie-brunner',
		category: 'audio-hifi',
		title: 'Kopfhörer: rechte Seite ohne Ton',
		description: 'Bluetooth-Kopfhörer, rechts kommt nichts mehr. Mit Kabel das gleiche.',
		brand: 'Sony',
		model: 'WH-1000XM3',
		timeframe: 'flexible',
		modes: ['shipping'],
		plz: '83301',
		photos: ['headphones'],
		ageDays: 24,
		quotes: [
			{
				repairer: 'elias-maier',
				priceCents: 49_00,
				days: 4,
				mode: 'shipping',
				message: 'Meist ist das Kabel im Bügel gebrochen. Ich löte es neu, Rückversand inklusive.',
				returnShipping: true,
				afterHours: 6
			}
		],
		order: {
			quote: 0,
			status: 'completed',
			paidDaysAgo: 21,
			outboundTracking: '00340434161094055566',
			returnTracking: '00340434161094066677',
			reviews: {
				customer: [4, 'Funktioniert wieder einwandfrei. Hat etwas länger gedauert als gedacht.'],
				repairer: [5, 'Alles bestens, danke für die Geduld.']
			}
		}
	}
];
