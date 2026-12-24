<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
</script>

<LegalPage title="Datenschutzerklärung" updated="24. Dezember 2026">
	<h2>1. Verantwortlich</h2>
	<p>
		Verantwortlich für die Verarbeitung deiner Daten auf RepairHub ist das Team, das im
		<a href="/impressum">Impressum</a> genannt ist:
		<span class="mark">[Name der verantwortlichen Person]</span>,
		<span class="mark">[Anschrift]</span>, <span class="mark">[E-Mail-Adresse]</span>.
	</p>
	<p>
		Kurz gesagt: Wir verarbeiten nur, was RepairHub zum Funktionieren braucht. Es gibt kein
		Tracking, keine Werbung und keine Analyse-Tools.
	</p>

	<h2>2. Welche Daten wir verarbeiten und wozu</h2>
	<h3>Beim Aufrufen der Seite</h3>
	<p>
		Unser Hoster bekommt technisch bedingt deine IP-Adresse, den Zeitpunkt, die aufgerufene Seite
		und deinen Browser. Das ist nötig, um die Seite auszuliefern und vor Missbrauch zu schützen
		(Art. 6 Abs. 1 lit. f DSGVO). Für den Schutz vor Missbrauch (z. B. zu viele Anmeldeversuche)
		zählen wir außerdem Anfragen pro IP-Adresse bzw. Konto. Diese Zähler löschen wir nach zwei
		Tagen.
	</p>

	<h3>Konto</h3>
	<p>
		Name, E-Mail-Adresse und Passwort (nur als sicherer Hash gespeichert), optional Profilbild, Über
		mich, PLZ und Ort. Meldest du dich mit Google an, bekommen wir von Google deinen Namen, deine
		E-Mail-Adresse und ggf. dein Profilbild. Rechtsgrundlage ist der Nutzungsvertrag (Art. 6 Abs. 1
		lit. b DSGVO).
	</p>

	<h3>Anfragen, Angebote, Aufträge, Chat</h3>
	<ul>
		<li>
			<strong>Öffentlich sichtbar</strong> sind deine Anfragen mit Fotos, dein Name, deine PLZ und dein
			Ort sowie dein Profil und Bewertungen, bei Reparateuren auch ihre aktiven Leistungen mit Fotos und
			Preisangabe. Die genaue Adresse ist nie öffentlich.
		</li>
		<li>
			<strong>Direktanfragen</strong>, die du über eine Leistung an einen bestimmten Reparateur
			schickst, sind nicht öffentlich. Sie sehen nur du, dieser Reparateur und die Admins.
		</li>
		<li>
			<strong>Deine Adresse</strong> sieht nur die andere Seite eines Auftrags, und nur von der Bezahlung
			bis zum Abschluss.
		</li>
		<li>
			<strong>Nachrichten und Chat-Bilder</strong> sehen nur die beiden Beteiligten. Admins sehen sie
			nur bei Meldungen und Streitfällen. Nachrichten werden vor der Buchung automatisch auf Kontaktdaten
			geprüft und dann markiert (Schutz vor Umgehung der Plattform, Art. 6 Abs. 1 lit. f DSGVO).
		</li>
		<li>
			Bei Reparateuren zusätzlich: Firmenname und USt-IdNr. (nie öffentlich), Kategorien,
			Einsatzradius, Übergabearten und die angelegten Leistungen.
		</li>
	</ul>
	<p>
		Rechtsgrundlage ist die Vermittlung und Abwicklung der Aufträge (Art. 6 Abs. 1 lit. b DSGVO).
	</p>

	<h3>Zahlungen und Auszahlungen</h3>
	<p>
		Die Zahlung gibst du direkt auf der Seite von Stripe ein. Wir sehen deine Karten- oder
		Kontodaten nicht, sondern nur, ob und wie viel bezahlt wurde (Reparaturpreis und Servicegebühr).
		Reparateure geben die für Auszahlungen nötigen Angaben (z. B. Identität und Bankverbindung)
		direkt bei Stripe an. Wir speichern nur die Kennung des Stripe-Kontos und ob es aktiv ist.
	</p>

	<h3>E-Mails</h3>
	<p>
		Wir schicken E-Mails für die Bestätigung deiner Adresse, zum Zurücksetzen des Passworts und,
		wenn du es eingestellt hast, Benachrichtigungen. Welche Benachrichtigungen du per E-Mail
		bekommst, stellst du unter Profil → Einstellungen ein. Versandte E-Mails protokollieren wir 30
		Tage lang, um Fehler zu finden.
	</p>

	<h3>Meldungen, Streitfälle, Sperren</h3>
	<p>
		Wenn du etwas meldest oder einen Streitfall eröffnest, speichern wir Grund, Text und die
		Entscheidung. Aktionen von Admins werden protokolliert. Das dient einem sicheren und fairen
		Marktplatz (Art. 6 Abs. 1 lit. f DSGVO).
	</p>

	<h2>3. Dienstleister, die Daten für uns verarbeiten</h2>
	<p>
		Wir nutzen diese Anbieter. Mit allen besteht bzw. ist ein Vertrag zur Auftragsverarbeitung nach
		Art. 28 DSGVO abzuschließen, soweit sie Daten in unserem Auftrag verarbeiten.
	</p>
	<dl class="space-y-4">
		<div>
			<dt class="font-semibold text-neutral-100">Vercel Inc. (Hosting)</dt>
			<dd>
				Liefert die Seite aus und führt den Server-Code aus, in der Region Frankfurt (fra1). Vercel
				ist ein US-Unternehmen. Eine Übermittlung in die USA ist möglich und auf das EU-US Data
				Privacy Framework bzw. Standardvertragsklauseln gestützt.
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">Supabase Inc. (Datenbank und Dateien)</dt>
			<dd>
				Speichert alle Daten von RepairHub sowie Fotos und Chat-Bilder, in der EU (Frankfurt). Dein
				Browser lädt Fotos direkt von Supabase. Chat-Bilder sind privat und nur über kurz gültige
				Links abrufbar.
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">Stripe Payments Europe Ltd. (Zahlungen)</dt>
			<dd>
				Wickelt Zahlungen, Erstattungen und Auszahlungen an Reparateure ab. Auf der Zahlungsseite
				von Stripe gelten zusätzlich die Datenschutzhinweise von Stripe; Stripe setzt dort eigene
				Cookies, z. B. zur Betrugsabwehr. Stripe ist für einen Teil der Daten selbst verantwortlich
				(z. B. Prüfung der Identität von Reparateuren).
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">Resend (E-Mail-Versand)</dt>
			<dd>
				Verschickt unsere E-Mails. Dafür bekommt Resend deine E-Mail-Adresse und den Inhalt der
				E-Mail. Resend sitzt in den USA (Data Privacy Framework bzw. Standardvertragsklauseln).
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">OpenStreetMap Foundation (Kartenkacheln)</dt>
			<dd>
				Die Karte auf den Anfrageseiten lädt Kartenbilder von tile.openstreetmap.org. Dabei bekommt
				die OpenStreetMap Foundation (Vereinigtes Königreich) deine IP-Adresse. Die Karte zeigt nur
				ungefähre Orte (PLZ), keine Adressen (Art. 6 Abs. 1 lit. f DSGVO). PLZ-Daten: GeoNames,
				lokal in unserer Datenbank gespeichert, ohne Abruf durch deinen Browser.
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">Google (Anmeldung mit Google, optional)</dt>
			<dd>
				Nur wenn du „Mit Google anmelden“ wählst: Google erfährt, dass du dich bei RepairHub
				anmeldest, und gibt uns Name, E-Mail-Adresse und ggf. Profilbild. Solange du kein eigenes
				Profilbild hochlädst, wird dein Google-Profilbild direkt von Servern von Google angezeigt;
				dabei bekommt Google die IP-Adresse der Personen, die dein Profil sehen. Ohne diese Wahl hat
				Google nichts mit RepairHub zu tun.
			</dd>
		</div>
	</dl>
	<p>
		Schriften und Symbole liefern wir selbst aus. Es werden keine Inhalte von Google Fonts, CDNs
		oder Werbenetzwerken geladen.
	</p>

	<h2>4. Cookies</h2>
	<p>
		Wir setzen nur technisch notwendige Cookies für die Anmeldung, keine Tracking- oder
		Werbe-Cookies. Dafür brauchen wir keine Einwilligung (§ 25 Abs. 2 TDDDG). Details stehen im
		<a href="/cookies">Cookie-Hinweis</a>.
	</p>

	<h2>5. Wie lange wir Daten speichern</h2>
	<ul>
		<li>Kontodaten: bis du dein Konto löschst.</li>
		<li>Anmeldung (Sitzung): endet nach 7 Tagen ohne Nutzung oder beim Abmelden.</li>
		<li>
			Anfragen laufen nach 30 Tagen ab, Angebote nach 7 Tagen. Sie bleiben in deinem Konto sichtbar,
			bis du es löschst.
		</li>
		<li>Hochgeladene Fotos, die nie verwendet wurden, löschen wir nach etwa einem Tag.</li>
		<li>E-Mail-Protokoll: 30 Tage. Zähler gegen Missbrauch: 2 Tage.</li>
		<li>
			Aufträge, Zahlungsdaten und zugehörige Nachrichten und Bewertungen bewahren wir auf, solange
			gesetzliche Aufbewahrungspflichten (z. B. Handels- und Steuerrecht) es verlangen, auch nach
			dem Löschen eines Kontos, dann ohne Namen.
		</li>
	</ul>

	<h2>6. Deine Daten herunterladen und dein Konto löschen</h2>
	<ul>
		<li>
			Unter Profil → Einstellungen lädst du alle deine Daten als JSON-Datei herunter (bis zu 3-mal
			am Tag). Andere Personen erscheinen darin nur mit Namen.
		</li>
		<li>
			Dort kannst du auch dein Konto löschen. Gelöscht werden Anfragen, Angebote, Leistungen, Fotos,
			Chat-Bilder, Adresse, Benachrichtigungen und Anmeldedaten. Aufträge, Nachrichten und
			Bewertungen bleiben für die andere Seite und die Buchhaltung erhalten, aber als „Gelöschter
			Nutzer“ (Art. 17 Abs. 3 DSGVO). Ein Auszahlungskonto bei Stripe wird geschlossen.
		</li>
	</ul>

	<h2>7. Deine Rechte</h2>
	<p>Nach der DSGVO hast du das Recht auf</p>
	<ul>
		<li>Auskunft über deine Daten (Art. 15),</li>
		<li>Berichtigung falscher Daten (Art. 16),</li>
		<li>Löschung (Art. 17) und Einschränkung der Verarbeitung (Art. 18),</li>
		<li>Datenübertragbarkeit (Art. 20), z. B. über den Daten-Export,</li>
		<li>
			<strong>Widerspruch</strong> gegen Verarbeitungen, die auf unserem berechtigten Interesse beruhen
			(Art. 21),
		</li>
		<li>
			Beschwerde bei einer Datenschutz-Aufsichtsbehörde (Art. 77), z. B. in deinem Bundesland:
			<span class="mark">[zuständige Aufsichtsbehörde]</span>.
		</li>
	</ul>
	<p>
		Schreib uns dafür an <span class="mark">[E-Mail-Adresse]</span>. Eine Pflicht, Daten
		bereitzustellen, gibt es nicht; ohne Name und E-Mail-Adresse kannst du RepairHub aber nicht
		nutzen. Automatische Entscheidungen im Sinne von Art. 22 DSGVO treffen wir nicht.
	</p>
</LegalPage>
