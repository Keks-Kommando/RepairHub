<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
</script>

<LegalPage title="Allgemeine Geschäftsbedingungen" updated="23. Dezember 2026">
	<h2>1. Worum es geht</h2>
	<p>
		RepairHub ist eine Online-Plattform, auf der Menschen mit einem kaputten Gegenstand („Kundinnen
		und Kunden“) Reparateurinnen und Reparateure finden („Reparateure“). Diese Bedingungen gelten
		für die Nutzung von RepairHub. Betreiber ist das im <a href="/impressum">Impressum</a> genannte Team.
	</p>

	<h2>2. RepairHub vermittelt nur</h2>
	<ul>
		<li>
			RepairHub stellt die Plattform bereit: Anfragen, Angebote, Chat, Zahlungsabwicklung und
			Bewertungen.
		</li>
		<li>
			Der Reparaturvertrag kommt <strong>direkt zwischen Kunde und Reparateur</strong> zustande, sobald
			der Kunde ein Angebot annimmt. RepairHub ist nicht Vertragspartner der Reparatur und führt keine
			Reparaturen selbst durch.
		</li>
		<li>
			Für die Reparatur selbst, ihre Qualität und Gewährleistung ist der Reparateur verantwortlich.
			Ob für den Reparaturvertrag Verbraucherrechte wie ein Widerrufsrecht gelten, hängt davon ab,
			ob der Reparateur gewerblich oder privat handelt. Gewerbliche Reparateure sind auf ihrer
			Profilseite als „Gewerblich“ gekennzeichnet.
		</li>
	</ul>

	<h2>3. Konto</h2>
	<ul>
		<li>
			Für Anfragen, Angebote und Nachrichten brauchst du ein Konto. Deine Angaben müssen stimmen,
			und du hältst dein Passwort geheim.
		</li>
		<li>
			Jedes Konto kann sowohl Anfragen stellen als auch, mit Reparateurprofil, Angebote abgeben.
		</li>
		<li>
			Wer Reparateur ist und Auszahlungen erhalten möchte, richtet dafür ein Stripe-Konto ein.
		</li>
	</ul>

	<h2>4. Anfragen und Angebote</h2>
	<ul>
		<li>
			Eine Anfrage ist <strong>30 Tage</strong> lang offen. Bis zum ersten Angebot kannst du sie frei
			bearbeiten, danach nur noch ergänzen.
		</li>
		<li>
			Ein Angebot gilt <strong>7 Tage</strong>. Es nennt Preis, voraussichtliche Dauer und die Art
			der Übergabe (Versand, vor Ort beim Reparateur oder beim Kunden zu Hause).
		</li>
		<li>
			Nimmst du ein Angebot an, entsteht ein Auftrag und alle anderen offenen Angebote zu dieser
			Anfrage werden abgelehnt.
		</li>
	</ul>

	<h2>5. Preis, Provision und Bezahlung</h2>
	<ul>
		<li>
			Der Kunde zahlt den Preis aus dem angenommenen Angebot, für ihn fallen keine weiteren Gebühren
			bei RepairHub an.
		</li>
		<li>
			Bezahlt wird über unseren Zahlungsdienstleister <strong>Stripe</strong>. Ein Auftrag, der
			nicht innerhalb von <strong>24 Stunden</strong> bezahlt wird, wird automatisch storniert.
		</li>
		<li>
			Das Geld wird <strong>zurückgehalten, bis der Auftrag abgeschlossen ist</strong>. Erst dann
			geht es an den Reparateur.
		</li>
		<li>
			RepairHub behält eine <strong>Provision von 3 %</strong> des Auftragspreises ein. Der Reparateur
			bekommt den Preis abzüglich dieser Provision. Der Satz wird bei jedem Auftrag gespeichert, wenn
			er entsteht: Ändert sich die Provision später, gilt für bestehende Aufträge weiter ihr eigener Satz.
			Die Auftragsseite zeigt ihn an.
		</li>
		<li>
			Hat der Reparateur noch kein aktives Auszahlungskonto, wird die Auszahlung gehalten und
			nachgeholt, sobald das Konto eingerichtet ist.
		</li>
	</ul>

	<h2>6. Ablauf eines Auftrags</h2>
	<ol>
		<li>Der Kunde bezahlt, danach sehen beide Seiten die nötigen Adressen.</li>
		<li>Das Gerät wird übergeben, der Reparateur meldet „Gerät erhalten“ und repariert.</li>
		<li>Der Reparateur meldet „Repariert“ und gibt das Gerät zurück.</li>
		<li>
			Der Kunde bestätigt den Abschluss. Meldet er sich <strong>7 Tage</strong> nach „Repariert“ nicht
			und hat kein Problem gemeldet, gilt der Auftrag als bestätigt und das Geld wird ausgezahlt. Zwei
			Tage vorher erinnern wir ihn daran.
		</li>
	</ol>

	<h2>7. Stornierung</h2>
	<ul>
		<li>
			Beide Seiten können einen Auftrag stornieren, <strong
				>solange die Arbeit noch nicht begonnen hat</strong
			>, also bevor der Reparateur „Gerät erhalten“ meldet.
		</li>
		<li>
			War der Auftrag schon bezahlt, bekommt der Kunde den <strong>vollen Betrag</strong> zurück. Die
			Gutschrift dauert je nach Zahlungsart ein paar Tage. Eine Provision fällt dann nicht an.
		</li>
		<li>Nach einer Stornierung ist die Anfrage wieder offen.</li>
		<li>
			Hat die Arbeit begonnen, ist eine Stornierung über RepairHub nicht mehr möglich. Bei Problemen
			hilft dann der Streitfall (Punkt 8).
		</li>
	</ul>

	<h2>8. Probleme und Streitfälle</h2>
	<ul>
		<li>
			Der Kunde kann ab der Bezahlung bis zur Bestätigung <strong>einmal pro Auftrag</strong> ein Problem
			melden, z. B. wenn das Gerät nicht repariert, beschädigt oder nicht zurückgegeben wurde.
		</li>
		<li>
			Dann wird der Auftrag angehalten: Es gibt keine automatische Bestätigung und keine Auszahlung.
			Beide Seiten können Stellung nehmen, Fotos liegen im Chat.
		</li>
		<li>
			Ein Admin von RepairHub entscheidet mit Begründung: volle Erstattung an den Kunden, Auszahlung
			an den Reparateur, eine Teilerstattung oder halbe-halbe. Bei einer Teilerstattung bekommt der
			Reparateur den Rest abzüglich der Provision. Die Entscheidung ist endgültig innerhalb von
			RepairHub.
		</li>
		<li>
			Der Weg zu den Gerichten bleibt beiden Seiten offen. Die Entscheidung auf RepairHub ersetzt
			kein Gerichtsurteil.
		</li>
	</ul>

	<h2>9. Bewertungen</h2>
	<ul>
		<li>
			Nach einem abgeschlossenen Auftrag können sich Kunde und Reparateur innerhalb von
			<strong>14 Tagen</strong> gegenseitig mit 1 bis 5 Sternen und einem Text bewerten.
		</li>
		<li>
			Bewertungen werden erst sichtbar, wenn beide bewertet haben oder die 14 Tage vorbei sind. So
			kann niemand auf die Bewertung des anderen reagieren.
		</li>
		<li>
			Bewertungen müssen ehrlich und sachlich sein. Admins können Bewertungen entfernen, die gegen
			diese Regeln verstoßen.
		</li>
	</ul>

	<h2>10. Was nicht erlaubt ist</h2>
	<ul>
		<li>Beleidigungen, Drohungen, Spam, Betrug und rechtswidrige Inhalte.</li>
		<li>Anfragen für gestohlene, gefälschte oder gefährliche Gegenstände.</li>
		<li>
			<strong>Kontaktdaten vor der Buchung:</strong> Telefonnummern, E-Mail-Adressen, Anschriften oder
			Messenger-Namen dürfen erst geteilt werden, wenn ein Auftrag bezahlt ist. Nachrichten mit Kontaktdaten
			vor der Buchung werden markiert und den Admins gemeldet.
		</li>
		<li>
			Aufträge, die über RepairHub angebahnt wurden, an der Plattform vorbei abzuwickeln, um die
			Provision zu sparen.
		</li>
	</ul>
	<p>
		Jeder kann Inhalte und Nutzer über „Melden“ anzeigen. Bei Verstößen können Admins Anfragen
		ausblenden, Bewertungen entfernen und Konten sperren. Ein gesperrtes Konto wird überall
		abgemeldet und kann sich nicht mehr anmelden.
	</p>

	<h2>11. Konto löschen</h2>
	<ul>
		<li>
			Du kannst dein Konto jederzeit unter Profil → Einstellungen löschen. Vorher kannst du deine
			Daten herunterladen.
		</li>
		<li>
			Solange ein Auftrag läuft (bezahlt, in Arbeit, repariert oder im Streitfall), ist das Löschen
			gesperrt. Unbezahlte Aufträge werden beim Löschen storniert.
		</li>
		<li>
			Deine Anfragen, Angebote, Fotos, Chat-Bilder, Adresse und Anmeldedaten werden gelöscht.
			Aufträge, Nachrichten und Bewertungen bleiben für die andere Seite und die Buchhaltung
			erhalten, aber ohne deinen Namen („Gelöschter Nutzer“). Mehr dazu in der
			<a href="/datenschutz">Datenschutzerklärung</a>.
		</li>
	</ul>

	<h2>12. Haftung</h2>
	<p>
		RepairHub haftet unbeschränkt bei Vorsatz und grober Fahrlässigkeit sowie bei Schäden an Leben,
		Körper und Gesundheit. Im Übrigen haftet RepairHub nur für die Verletzung wesentlicher Pflichten
		und begrenzt auf den typischen, vorhersehbaren Schaden. Für die Reparatur selbst haftet der
		Reparateur. Wir bemühen uns, dass RepairHub erreichbar ist, können das aber nicht garantieren.
	</p>

	<h2>13. Änderungen und Schluss</h2>
	<ul>
		<li>
			Ändern sich diese Bedingungen, informieren wir dich vorher. Für bestehende Aufträge gelten die
			Bedingungen, die bei ihrer Entstehung galten.
		</li>
		<li>Es gilt deutsches Recht.</li>
		<li>Ist eine Regel unwirksam, bleiben die übrigen gültig.</li>
	</ul>
</LegalPage>
