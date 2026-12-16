// Sending emails through Resend (#51), with the outbox as record and fallback. Without
// RESEND_API_KEY or MAIL_FROM nothing is sent: the email is stored as `skipped` and a line
// without personal data is logged. The super admin sees the outbox and the setup steps under
// Admin → Einrichtung.
import { AsyncLocalStorage } from 'node:async_hooks';
import { and, count, desc, eq, inArray, lt, or, sql } from 'drizzle-orm';
import { MAIL_FROM, RESEND_API_KEY, RESEND_API_URL } from '$app/env/private';
import { appOrigin } from '#lib/server/app-origin.ts';
import { db } from '#lib/server/db/index.ts';
import { emailOutbox } from '#lib/server/db/schema.ts';
import { isUndeliverableAddress, UNSUBSCRIBE_PATH, type RenderedEmail } from '#lib/email.ts';

type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export const mailConfigured = Boolean(RESEND_API_KEY && MAIL_FROM);

/** What is missing for sending, for the super admin's warning. Empty when set up. */
export function missingMailSettings(): string[] {
	return [!RESEND_API_KEY && 'RESEND_API_KEY', !MAIL_FROM && 'MAIL_FROM'].filter((x): x is string =>
		Boolean(x)
	);
}

export const mailSender = MAIL_FROM ?? null;
/** Links in emails point here (on a preview: the preview, not production). */
export const mailOrigin = appOrigin ?? 'http://localhost:5173';

// ---------------------------------------------------------------------------
// Transport

export type OutgoingMail = RenderedEmail & {
	to: string;
	/** Same key, same email: Resend sends it only once (retries are safe). */
	idempotencyKey: string;
	unsubscribe: boolean;
};

export type MailTransport = (mail: OutgoingMail) => Promise<{ id: string }>;

/** Resend's REST API (no SDK needed). */
const resendTransport: MailTransport = async (mail) => {
	const res = await fetch(`${RESEND_API_URL}/emails`, {
		method: 'POST',
		headers: {
			Authorization: `Bearer ${RESEND_API_KEY}`,
			'Content-Type': 'application/json',
			'Idempotency-Key': mail.idempotencyKey
		},
		body: JSON.stringify({
			from: MAIL_FROM,
			to: [mail.to],
			subject: mail.subject,
			html: mail.html,
			text: mail.text,
			...(mail.unsubscribe
				? { headers: { 'List-Unsubscribe': `<${new URL(UNSUBSCRIBE_PATH, mailOrigin).href}>` } }
				: {})
		})
	});
	const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
	if (!res.ok || !body.id) {
		throw new Error(`Resend ${res.status}: ${body.message ?? 'unbekannter Fehler'}`);
	}
	return { id: body.id };
};

let transport: MailTransport = resendTransport;

/** For tests: replace the transport (e.g. a mock) and get the old one back. */
export function setMailTransport(next: MailTransport | null): MailTransport {
	const previous = transport;
	transport = next ?? resendTransport;
	return previous;
}

// ---------------------------------------------------------------------------
// Request context: emails written during a request are sent when it is done

const requestOutbox = new AsyncLocalStorage<Set<string>>();

/** Runs `fn` (one request) and then sends the emails it queued, after its transactions ended. */
export async function withMailQueue<T>(fn: () => Promise<T>): Promise<T> {
	const ids = new Set<string>();
	try {
		return await requestOutbox.run(ids, fn);
	} finally {
		if (ids.size) {
			await deliverOutbox([...ids]).catch((e) => console.error('[mail] Versand fehlgeschlagen', e));
		}
	}
}

// ---------------------------------------------------------------------------
// Writing and sending

export type MailRecord = {
	to: string;
	userId: string | null;
	kind: string;
	groupKey?: string | null;
	email: RenderedEmail;
};

/** Why an email is not sent, or null. */
function skipReason(to: string): string | null {
	if (!mailConfigured) {
		const missing = missingMailSettings();
		return `E-Mail nicht eingerichtet (${missing.join(', ')} ${missing.length > 1 ? 'fehlen' : 'fehlt'})`;
	}
	if (isUndeliverableAddress(to)) return 'Testadresse, wird nie verschickt';
	return null;
}

/**
 * Writes an email to the outbox with the caller's transaction. It is sent after the request
 * (or by the daily cron), so a rolled-back action never sends one.
 */
export async function queueMail(executor: Db, record: MailRecord) {
	const reason = skipReason(record.to);
	const [row] = await executor
		.insert(emailOutbox)
		.values({
			userId: record.userId,
			toAddress: record.to,
			kind: record.kind,
			groupKey: record.groupKey ?? null,
			subject: record.email.subject,
			html: record.email.html,
			textBody: record.email.text,
			status: reason ? 'skipped' : 'pending',
			reason
		})
		.returning({ id: emailOutbox.id });
	if (reason) {
		console.info(`[mail] nicht gesendet: ${record.kind} (${reason})`);
		return;
	}
	const ids = requestOutbox.getStore();
	if (ids) ids.add(row.id);
}

const REDACTED = '(Inhalt nicht gespeichert: enthält einen persönlichen Link)';

/**
 * Sends one email right away (password reset, confirmation, test). With `sensitive` the outbox
 * keeps only the subject, never the link in it. Returns how it went.
 */
export async function sendMailNow(
	record: MailRecord & { sensitive?: boolean }
): Promise<{ status: 'sent' | 'skipped' | 'failed'; reason: string | null }> {
	const reason = skipReason(record.to);
	const [row] = await db
		.insert(emailOutbox)
		.values({
			userId: record.userId,
			toAddress: record.to,
			kind: record.kind,
			groupKey: record.groupKey ?? null,
			subject: record.email.subject,
			html: record.sensitive ? REDACTED : record.email.html,
			textBody: record.sensitive ? REDACTED : record.email.text,
			status: reason ? 'skipped' : 'sending',
			reason,
			attempts: reason ? 0 : 1
		})
		.returning({ id: emailOutbox.id });
	if (reason) {
		console.info(`[mail] nicht gesendet: ${record.kind} (${reason})`);
		return { status: 'skipped', reason };
	}
	return send(row.id, record.to, record.email, record.kind.startsWith('notification:'));
}

async function send(id: string, to: string, email: RenderedEmail, unsubscribe: boolean) {
	try {
		const { id: providerId } = await transport({
			...email,
			to,
			idempotencyKey: `outbox-${id}`,
			unsubscribe
		});
		await db
			.update(emailOutbox)
			.set({ status: 'sent', providerId, sentAt: new Date(), reason: null })
			.where(eq(emailOutbox.id, id));
		return { status: 'sent' as const, reason: null };
	} catch (e) {
		const reason = (e instanceof Error ? e.message : String(e)).slice(0, 500);
		await db.update(emailOutbox).set({ status: 'failed', reason }).where(eq(emailOutbox.id, id));
		console.error(`[mail] Versand fehlgeschlagen (${id}): ${reason}`);
		return { status: 'failed' as const, reason };
	}
}

/**
 * Sends queued emails and returns how many went out. Each row is claimed first, so two runs
 * never send the same one.
 */
export async function deliverOutbox(ids: string[]) {
	if (!ids.length || !mailConfigured) return 0;
	const claimed = await db
		.update(emailOutbox)
		.set({ status: 'sending', attempts: sql`${emailOutbox.attempts} + 1` })
		.where(and(inArray(emailOutbox.id, ids), inArray(emailOutbox.status, ['pending', 'failed'])))
		.returning();
	let sent = 0;
	for (const row of claimed) {
		const result = await send(
			row.id,
			row.toAddress,
			{ subject: row.subject, html: row.html, text: row.textBody },
			row.kind.startsWith('notification:')
		);
		if (result.status === 'sent') sent++;
	}
	return sent;
}

const MAX_ATTEMPTS = 3;

/**
 * Daily cron: sends what a request didn't (crash, timeout), retries failed ones up to 3 times
 * within a day, and deletes rows older than 30 days.
 */
export async function maintainOutbox(): Promise<{ sent: number; pruned: number }> {
	const stale = await db
		.select({ id: emailOutbox.id })
		.from(emailOutbox)
		.where(
			or(
				and(
					eq(emailOutbox.status, 'pending'),
					lt(emailOutbox.createdAt, sql`now() - interval '5 minutes'`)
				),
				and(
					eq(emailOutbox.status, 'sending'),
					lt(emailOutbox.createdAt, sql`now() - interval '10 minutes'`)
				),
				and(
					eq(emailOutbox.status, 'failed'),
					lt(emailOutbox.attempts, MAX_ATTEMPTS),
					sql`${emailOutbox.createdAt} > now() - interval '1 day'`,
					// Only queued emails can be sent again; "sent now" ones keep no body when sensitive.
					sql`${emailOutbox.html} not like '(Inhalt nicht gespeichert%'`
				)
			)
		)
		.limit(200);
	if (stale.length) {
		// A stuck `sending` row goes back to `pending` so deliverOutbox can claim it.
		await db
			.update(emailOutbox)
			.set({ status: 'pending' })
			.where(
				and(
					inArray(
						emailOutbox.id,
						stale.map((r) => r.id)
					),
					eq(emailOutbox.status, 'sending')
				)
			);
	}
	const sent = await deliverOutbox(stale.map((r) => r.id));
	const pruned = await db
		.delete(emailOutbox)
		.where(lt(emailOutbox.createdAt, sql`now() - interval '30 days'`))
		.returning({ id: emailOutbox.id });
	return { sent, pruned: pruned.length };
}

/** The last emails for the super admin, and counts per status (last 30 days). */
export async function listOutbox(limit = 50) {
	const [rows, counts] = await Promise.all([
		db
			.select({
				id: emailOutbox.id,
				toAddress: emailOutbox.toAddress,
				kind: emailOutbox.kind,
				subject: emailOutbox.subject,
				textBody: emailOutbox.textBody,
				status: emailOutbox.status,
				reason: emailOutbox.reason,
				createdAt: emailOutbox.createdAt,
				sentAt: emailOutbox.sentAt
			})
			.from(emailOutbox)
			.orderBy(desc(emailOutbox.createdAt))
			.limit(limit),
		db
			.select({ status: emailOutbox.status, n: count() })
			.from(emailOutbox)
			.groupBy(emailOutbox.status)
	]);
	return {
		rows,
		counts: Object.fromEntries(counts.map((c) => [c.status, c.n])) as Partial<
			Record<(typeof rows)[number]['status'], number>
		>
	};
}
