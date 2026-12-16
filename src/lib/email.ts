// Email templates (#51): one simple layout in the RepairHub look (dark, emerald accent), as HTML
// and as plain text. Pure functions, so they are unit-tested.

export type EmailContent = {
	subject: string;
	/** Short line many mail apps show next to the subject. */
	preheader?: string;
	heading: string;
	paragraphs: string[];
	button?: { label: string; url: string };
	/** Text under the button, e.g. "Der Link gilt 1 Stunde." */
	note?: string;
	/**
	 * `notification`: footer with a link to switch these emails off. `account`: emails the user
	 * can't switch off (password reset, confirmation), with a short "why you get this".
	 */
	footer: 'notification' | 'account';
};

export type RenderedEmail = { subject: string; html: string; text: string };

/** Where users switch email notifications off (anchor of the form in the settings). */
export const UNSUBSCRIBE_PATH = '/profil/einstellungen#benachrichtigungen';

export function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

/** Only http(s) links go into an email; anything else becomes the start page. */
export function safeUrl(url: string, origin: string): string {
	try {
		const parsed = new URL(url, origin);
		return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : origin;
	} catch {
		return origin;
	}
}

const colors = {
	page: '#0a0a0a',
	card: '#171717',
	edge: '#262626',
	text: '#e5e5e5',
	muted: '#a3a3a3',
	accent: '#34d399',
	onAccent: '#0a0a0a'
};

export function renderEmail(content: EmailContent, origin: string): RenderedEmail {
	const home = safeUrl('/', origin);
	const unsubscribe = safeUrl(UNSUBSCRIBE_PATH, origin);
	const button = content.button
		? { label: content.button.label, url: safeUrl(content.button.url, origin) }
		: null;
	const footerText =
		content.footer === 'notification'
			? 'Du bekommst diese E-Mail, weil du bei RepairHub Benachrichtigungen per E-Mail eingeschaltet hast.'
			: 'Du bekommst diese E-Mail wegen deines Kontos bei RepairHub.';

	const p = (text: string) =>
		`<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${colors.text}">${escapeHtml(text).replaceAll('\n', '<br>')}</p>`;

	const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(content.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${colors.page};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
${content.preheader ? `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(content.preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${colors.page}">
<tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 0 16px">
<a href="${escapeHtml(home)}" style="font-size:20px;font-weight:700;color:${colors.text};text-decoration:none">Repair<span style="color:${colors.accent}">Hub</span></a>
</td></tr>
<tr><td style="background:${colors.card};border:1px solid ${colors.edge};border-radius:12px;padding:32px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:30px;color:${colors.text}">${escapeHtml(content.heading)}</h1>
${content.paragraphs.map(p).join('\n')}
${
	button
		? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 16px"><tr><td style="background:${colors.accent};border-radius:6px">
<a href="${escapeHtml(button.url)}" style="display:inline-block;padding:12px 20px;font-size:16px;font-weight:600;color:${colors.onAccent};text-decoration:none">${escapeHtml(button.label)}</a>
</td></tr></table>`
		: ''
}
${content.note ? `<p style="margin:0;font-size:14px;line-height:20px;color:${colors.muted}">${escapeHtml(content.note)}</p>` : ''}
</td></tr>
<tr><td style="padding:16px 8px 0;font-size:12px;line-height:18px;color:${colors.muted}">
${escapeHtml(footerText)}
${content.footer === 'notification' ? `<br><a href="${escapeHtml(unsubscribe)}" style="color:${colors.muted}">E-Mail-Benachrichtigungen ändern oder abbestellen</a>` : ''}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

	const text = [
		content.heading,
		'',
		...content.paragraphs.flatMap((t) => [t, '']),
		...(button ? [`${button.label}: ${button.url}`, ''] : []),
		...(content.note ? [content.note, ''] : []),
		'--',
		footerText,
		...(content.footer === 'notification'
			? [`E-Mail-Benachrichtigungen ändern oder abbestellen: ${unsubscribe}`]
			: [])
	].join('\n');

	return { subject: content.subject, html, text };
}

/**
 * Addresses that can never receive mail (RFC 2606 / 6761): test accounts use them. They are
 * never sent to the provider, so test data can't hurt the sender's reputation.
 */
export function isUndeliverableAddress(email: string): boolean {
	const domain = email.toLowerCase().split('@').pop() ?? '';
	return (
		/\.(invalid|test|example|localhost)$/.test(domain) ||
		/^(example\.(com|net|org)|localhost)$/.test(domain)
	);
}

/** A chat sends at most one email per conversation and user in this time. */
export const MESSAGE_EMAIL_INTERVAL_MINUTES = 15;
