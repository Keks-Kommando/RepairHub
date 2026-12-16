// Places where an email will go out once #51 (Resend) exists. Until then they only log, without
// personal data.

/** After a user deleted their own account (#16): "Dein Konto wurde gelöscht". */
export async function onAccountDeleted(contact: { email: string; name: string }) {
	void contact;
	console.info(
		'[#51] Konto gelöscht: Bestätigungs-E-Mail folgt, sobald E-Mails eingerichtet sind.'
	);
}
