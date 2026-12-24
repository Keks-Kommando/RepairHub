// Own account (#16, DSGVO): data export (Art. 15/20) and deleting the account (Art. 17).
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.ts';
import {
	account,
	conversation,
	dispute,
	disputeStatement,
	message,
	messageImage,
	notification,
	order,
	orderEvent,
	quote,
	repairRequest,
	repairerProfile,
	report,
	requestImage,
	listingImage,
	serviceListing,
	review,
	user,
	userAddress
} from '#lib/server/db/schema.ts';
import { DomainError } from '#lib/server/errors.ts';
import { cancelOrder } from '#lib/server/orders.ts';
import {
	chatImageSignedUrls,
	deleteChatImages,
	deletePhotos,
	photoUrl,
	storageEnabled
} from '#lib/server/storage.ts';
import { anonymiseInTx, closePayoutAccount } from '#lib/server/superadmin.ts';
import { exportSavedAndHidden } from '#lib/server/saved-requests.ts';

/** Signed links in the export work this long (the chat images are private). */
export const EXPORT_LINK_HOURS = 24;

const other = alias(user, 'other');

/**
 * Everything we store about the user, as one JSON document. Other people appear by name only
 * (no email, address or ids of theirs). Private chat images come as signed links.
 */
export async function exportUserData(userId: string) {
	const [me] = await db.select().from(user).where(eq(user.id, userId));
	if (!me) throw new DomainError('Konto nicht gefunden.');

	const [address] = await db.select().from(userAddress).where(eq(userAddress.userId, userId));
	const [repairer] = await db
		.select()
		.from(repairerProfile)
		.where(eq(repairerProfile.userId, userId));

	const requests = await db
		.select()
		.from(repairRequest)
		.where(eq(repairRequest.customerId, userId))
		.orderBy(asc(repairRequest.createdAt));
	const photos = requests.length
		? await db
				.select()
				.from(requestImage)
				.where(
					inArray(
						requestImage.requestId,
						requests.map((r) => r.id)
					)
				)
		: [];

	const listings = await db
		.select()
		.from(serviceListing)
		.where(eq(serviceListing.repairerId, userId))
		.orderBy(asc(serviceListing.createdAt));
	const listingPhotos = listings.length
		? await db
				.select()
				.from(listingImage)
				.where(
					inArray(
						listingImage.listingId,
						listings.map((l) => l.id)
					)
				)
		: [];

	const quotes = await db
		.select({ quote, requestTitle: repairRequest.title })
		.from(quote)
		.innerJoin(repairRequest, eq(quote.requestId, repairRequest.id))
		.where(eq(quote.repairerId, userId))
		.orderBy(asc(quote.createdAt));

	const orders = await db
		.select({ order, requestTitle: repairRequest.title, otherName: other.name })
		.from(order)
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.innerJoin(
			other,
			// The other side of the order.
			or(
				and(eq(order.customerId, userId), eq(other.id, order.repairerId)),
				and(eq(order.repairerId, userId), eq(other.id, order.customerId))
			)
		)
		.where(or(eq(order.customerId, userId), eq(order.repairerId, userId)))
		.orderBy(asc(order.createdAt));
	const orderIds = orders.map((o) => o.order.id);
	const events = orderIds.length
		? await db
				.select()
				.from(orderEvent)
				.where(inArray(orderEvent.orderId, orderIds))
				.orderBy(asc(orderEvent.createdAt))
		: [];
	const disputes = orderIds.length
		? await db.select().from(dispute).where(inArray(dispute.orderId, orderIds))
		: [];
	const statements = disputes.length
		? await db
				.select()
				.from(disputeStatement)
				.where(
					inArray(
						disputeStatement.disputeId,
						disputes.map((d) => d.id)
					)
				)
				.orderBy(asc(disputeStatement.createdAt))
		: [];

	const conversations = await db
		.select({ conversation, requestTitle: repairRequest.title, otherName: other.name })
		.from(conversation)
		.innerJoin(repairRequest, eq(conversation.requestId, repairRequest.id))
		.innerJoin(
			other,
			or(
				and(eq(conversation.customerId, userId), eq(other.id, conversation.repairerId)),
				and(eq(conversation.repairerId, userId), eq(other.id, conversation.customerId))
			)
		)
		.where(or(eq(conversation.customerId, userId), eq(conversation.repairerId, userId)));
	const conversationIds = conversations.map((c) => c.conversation.id);
	const messages = conversationIds.length
		? await db
				.select()
				.from(message)
				.where(inArray(message.conversationId, conversationIds))
				.orderBy(asc(message.createdAt))
		: [];
	const images = messages.length
		? await db
				.select()
				.from(messageImage)
				.where(
					inArray(
						messageImage.messageId,
						messages.map((m) => m.id)
					)
				)
				.orderBy(asc(messageImage.sortOrder))
		: [];
	const signed =
		storageEnabled && images.length
			? await chatImageSignedUrls(
					images.map((i) => i.storagePath),
					EXPORT_LINK_HOURS * 60 * 60
				)
			: new Map<string, string>();

	const reviewsWritten = await db
		.select({ review, aboutName: other.name, requestTitle: repairRequest.title })
		.from(review)
		.innerJoin(other, eq(review.subjectId, other.id))
		.innerJoin(order, eq(review.orderId, order.id))
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.where(eq(review.authorId, userId));
	const reviewsReceived = await db
		.select({ review, fromName: other.name, requestTitle: repairRequest.title })
		.from(review)
		.innerJoin(other, eq(review.authorId, other.id))
		.innerJoin(order, eq(review.orderId, order.id))
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.where(eq(review.subjectId, userId));

	const notifications = await db
		.select()
		.from(notification)
		.where(eq(notification.userId, userId))
		.orderBy(asc(notification.createdAt));
	const reports = await db
		.select()
		.from(report)
		.where(eq(report.reporterId, userId))
		.orderBy(asc(report.createdAt));
	// Merkliste and hidden requests of the swipe view (#62, #63).
	const { merkliste, ausgeblendet } = await exportSavedAndHidden(userId);

	const roleIn = (o: typeof order.$inferSelect) =>
		o.customerId === userId ? 'Auftraggeber' : 'Reparateur';
	const who = (actorId: string | null) =>
		actorId === null ? 'System' : actorId === userId ? 'du' : 'andere Seite';

	return {
		hinweis: `Datenexport von RepairHub vom ${new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}. Andere Personen erscheinen nur mit Namen. Links zu Chat-Bildern gelten ${EXPORT_LINK_HOURS} Stunden.`,
		profil: {
			name: me.name,
			email: me.email,
			emailBestaetigt: me.emailVerified,
			plz: me.plz,
			ort: me.city,
			ueberMich: me.bio,
			profilbild: me.image,
			benachrichtigungen: me.notificationPrefs,
			registriertAm: me.createdAt
		},
		adresse: address
			? {
					strasse: address.street,
					hausnummer: address.houseNumber,
					plz: address.plz,
					ort: address.city,
					versandadresse: address.shippingStreet
						? {
								strasse: address.shippingStreet,
								hausnummer: address.shippingHouseNumber,
								plz: address.shippingPlz,
								ort: address.shippingCity
							}
						: null
				}
			: null,
		reparateurProfil: repairer
			? {
					aktiv: repairer.enabled,
					art: repairer.kind,
					firma: repairer.companyName,
					ustId: repairer.vatId,
					beschreibung: repairer.description,
					umkreisKm: repairer.serviceRadiusKm,
					uebergabe: repairer.handoverModes,
					auszahlungskonto: repairer.stripeStatus
				}
			: null,
		anfragen: requests.map((r) => ({
			titel: r.title,
			beschreibung: r.description,
			marke: r.brand,
			modell: r.model,
			budgetCent: r.budgetCents,
			zeitrahmen: r.timeframe,
			uebergabe: r.handoverModes,
			plz: r.plz,
			ort: r.city,
			status: r.status,
			erstelltAm: r.createdAt,
			laeuftAbAm: r.expiresAt,
			fotos: photos
				.filter((p) => p.requestId === r.id)
				.map((p) => (storageEnabled ? photoUrl(p.storagePath) : p.storagePath))
		})),
		leistungen: listings.map((l) => ({
			titel: l.title,
			beschreibung: l.description,
			preisAbCent: l.priceFromCents,
			uebergabe: l.handoverModes,
			aktiv: l.isActive,
			erstelltAm: l.createdAt,
			fotos: listingPhotos
				.filter((p) => p.listingId === l.id)
				.map((p) => (storageEnabled ? photoUrl(p.storagePath) : p.storagePath))
		})),
		angebote: quotes.map(({ quote: q, requestTitle }) => ({
			anfrage: requestTitle,
			preisCent: q.priceCents,
			dauerTage: q.estimatedDays,
			uebergabe: q.handoverMode,
			nachricht: q.message,
			teile: q.partsNote,
			status: q.status,
			erstelltAm: q.createdAt
		})),
		auftraege: orders.map(({ order: o, requestTitle, otherName }) => {
			const d = disputes.find((x) => x.orderId === o.id);
			return {
				anfrage: requestTitle,
				deineRolle: roleIn(o),
				andereSeite: otherName,
				preisCent: o.priceCents,
				provisionCent: o.commissionCents,
				auszahlungCent: o.payoutCents,
				// Paid by the customer on top of the price (Käuferschutz); 0 for orders from before it.
				servicegebuehrCent: o.serviceFeeCents,
				gezahltGesamtCent: o.priceCents + o.serviceFeeCents,
				uebergabe: o.handoverMode,
				status: o.status,
				sendungHin: o.outboundTracking,
				sendungRueck: o.returnTracking,
				bezahltAm: o.paidAt,
				abgeschlossenAm: o.completedAt,
				verlauf: events
					.filter((e) => e.orderId === o.id)
					.map((e) => ({
						status: e.toStatus,
						von: who(e.actorId),
						notiz: e.note,
						am: e.createdAt
					})),
				streitfall: d
					? {
							grund: d.reason,
							beschreibung: d.details,
							status: d.status,
							entscheidung: d.decision,
							erstattungCent: d.refundCents,
							auszahlungCent: d.payoutCents,
							begruendung: d.decisionNote,
							stellungnahmen: statements
								.filter((st) => st.disputeId === d.id)
								.map((st) => ({
									von: st.authorId === userId ? 'du' : st.authorRole,
									text: st.body,
									am: st.createdAt
								}))
						}
					: null
			};
		}),
		unterhaltungen: conversations.map(({ conversation: c, requestTitle, otherName }) => ({
			anfrage: requestTitle,
			mit: otherName,
			nachrichten: messages
				.filter((m) => m.conversationId === c.id)
				.map((m) => ({
					von: m.senderId === userId ? 'du' : otherName,
					text: m.body,
					am: m.createdAt,
					bilder: images
						.filter((i) => i.messageId === m.id)
						.map((i) => signed.get(i.storagePath) ?? '(Link nicht verfügbar)')
				}))
		})),
		bewertungenGeschrieben: reviewsWritten.map(({ review: r, aboutName, requestTitle }) => ({
			ueber: aboutName,
			auftrag: requestTitle,
			sterne: r.rating,
			text: r.text,
			am: r.createdAt,
			entfernt: Boolean(r.removedAt)
		})),
		bewertungenErhalten: reviewsReceived.map(({ review: r, fromName, requestTitle }) => ({
			von: fromName,
			auftrag: requestTitle,
			sterne: r.rating,
			text: r.text,
			am: r.createdAt,
			veroeffentlicht: Boolean(r.publishedAt),
			entfernt: Boolean(r.removedAt)
		})),
		benachrichtigungen: notifications.map((n) => ({
			titel: n.title,
			text: n.body,
			am: n.createdAt,
			gelesen: Boolean(n.readAt)
		})),
		meldungen: reports.map((r) => ({
			art: r.targetType,
			grund: r.reason,
			text: r.details,
			status: r.status,
			ergebnis: r.resolutionAction,
			am: r.createdAt
		})),
		merkliste,
		ausgeblendeteAnfragen: ausgeblendet
	};
}

/** Orders that still need both sides; the account can't be deleted while one exists. */
export const BLOCKING_ORDER_STATUSES = ['paid', 'in_progress', 'repaired', 'disputed'] as const;

export async function openOrdersOf(userId: string) {
	return db
		.select({ id: order.id, status: order.status, title: repairRequest.title })
		.from(order)
		.innerJoin(repairRequest, eq(order.requestId, repairRequest.id))
		.where(
			and(
				or(eq(order.customerId, userId), eq(order.repairerId, userId)),
				inArray(order.status, [...BLOCKING_ORDER_STATUSES])
			)
		);
}

/**
 * Deletes the user's own account (#16) through the super admin's anonymise path: orders and
 * reviews stay for the other side's records and bookkeeping, shown as "Gelöschter Nutzer".
 * Unpaid orders are cancelled first; open orders block it. Photos and chat images go from
 * Storage, the Stripe payout account is closed.
 */
export async function deleteOwnAccount(userId: string) {
	const open = await openOrdersOf(userId);
	if (open.length) {
		throw new DomainError(
			`Du hast noch ${open.length === 1 ? 'einen laufenden Auftrag' : `${open.length} laufende Aufträge`}. Schließt ${open.length === 1 ? 'ihn' : 'sie'} erst ab, damit die andere Seite nicht hängen bleibt.`
		);
	}
	const unpaid = await db
		.select({ id: order.id })
		.from(order)
		.where(
			and(
				or(eq(order.customerId, userId), eq(order.repairerId, userId)),
				eq(order.status, 'awaiting_payment')
			)
		);
	for (const o of unpaid) await cancelOrder(o.id, userId, 'Konto gelöscht');

	const [payout] = await db
		.select({ accountId: repairerProfile.stripeAccountId })
		.from(repairerProfile)
		.where(eq(repairerProfile.userId, userId));

	let paths = { photoPaths: [] as string[], chatPaths: [] as string[] };
	await db.transaction(async (tx) => {
		paths = await anonymiseInTx(tx, userId);
	});
	await deletePhotos(paths.photoPaths);
	await deleteChatImages(paths.chatPaths);
	const stripeNote = payout?.accountId ? await closePayoutAccount(payout.accountId) : '';
	// TODO(#51): confirmation email ("Dein Konto wurde gelöscht"). The address is gone from the
	// database by now, so the caller passes it in before deleting once emails exist.
	return { cancelledUnpaid: unpaid.length, stripeNote };
}

/** #12: how the user can log in: with a password and/or with Google. */
export async function getLoginMethods(userId: string) {
	const rows = await db
		.select({ providerId: account.providerId })
		.from(account)
		.where(eq(account.userId, userId));
	return {
		hasPassword: rows.some((r) => r.providerId === 'credential'),
		googleLinked: rows.some((r) => r.providerId === 'google')
	};
}

/** #12: removes the Google link. Refused without a password, or the account would be locked. */
export async function unlinkGoogle(userId: string) {
	const { hasPassword, googleLinked } = await getLoginMethods(userId);
	if (!googleLinked) throw new DomainError('Google ist nicht verbunden.');
	if (!hasPassword) {
		throw new DomainError(
			'Lege zuerst ein Passwort fest, sonst kommst du nicht mehr in dein Konto.'
		);
	}
	await db.delete(account).where(and(eq(account.userId, userId), eq(account.providerId, 'google')));
}
