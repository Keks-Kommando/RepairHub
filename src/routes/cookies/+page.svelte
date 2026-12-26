<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
</script>

<LegalPage title="Cookie-Hinweis" updated="23. Dezember 2026">
	<p>
		RepairHub setzt <strong>nur technisch notwendige Cookies</strong>. Es gibt keine Tracking-,
		Analyse- oder Werbe-Cookies und keine Inhalte von Werbenetzwerken. Deshalb brauchen wir keine
		Einwilligung und zeigen kein Cookie-Banner (§ 25 Abs. 2 Nr. 2 TDDDG).
	</p>

	<h2>Diese Cookies setzen wir</h2>
	<dl class="space-y-4">
		<div>
			<dt class="font-semibold text-neutral-100">better-auth.session_token</dt>
			<dd>
				Hält dich angemeldet. Wird beim Anmelden gesetzt und beim Abmelden oder nach 7 Tagen ohne
				Nutzung gelöscht. Ohne Anmeldung wird er nicht gesetzt.
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">better-auth.state</dt>
			<dd>
				Nur bei „Mit Google anmelden“: schützt den Anmeldevorgang vor Fälschungen und gilt höchstens
				5 Minuten.
			</dd>
		</div>
		<div>
			<dt class="font-semibold text-neutral-100">better-auth.impersonator_session</dt>
			<dd>
				Nur für die Verwaltung: Wenn ein Admin zur Hilfe ein Konto übernimmt, führt dieses Cookie
				zurück ins eigene Admin-Konto.
			</dd>
		</div>
	</dl>
	<p>
		Auf der sicheren Verbindung (HTTPS) beginnen die Namen mit „__Secure-“. Alle Cookies sind für
		Skripte unlesbar (HttpOnly) und werden nur an RepairHub geschickt.
	</p>

	<h2>Bei der Zahlung</h2>
	<p>
		Zum Bezahlen wechselst du auf die Seite von Stripe (checkout.stripe.com). Dort setzt Stripe
		eigene, für die Zahlung und Betrugsabwehr nötige Cookies. Dafür gelten die Hinweise von Stripe.
	</p>

	<p>
		Mehr dazu, welche Daten wir verarbeiten, steht in der
		<a href="/datenschutz">Datenschutzerklärung</a>.
	</p>
</LegalPage>
