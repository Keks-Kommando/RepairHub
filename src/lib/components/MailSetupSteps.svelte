<script lang="ts">
	// What the super admin has to do so emails (#51), password reset (#11) and email confirmation
	// (#10) work. Shown on Admin → Einrichtung while something is missing.
	let { missing, origin }: { missing: string[]; origin: string } = $props();
</script>

<ol class="list-inside list-decimal space-y-2 text-sm text-neutral-300">
	<li>
		Konto bei <a href="https://resend.com" class="underline" target="_blank" rel="noreferrer"
			>resend.com</a
		> anlegen (kostenlos bis 3.000 E-Mails im Monat).
	</li>
	<li>
		Unter <em>Domains → Add Domain</em> die eigene Domain eintragen (z. B.
		<code>repairhub.de</code>) und die angezeigten DNS-Einträge (SPF/MX, DKIM, optional DMARC) beim
		Domain-Anbieter anlegen. Warten, bis Resend die Domain als <em>Verified</em> zeigt.
	</li>
	<li>
		Unter <em>API Keys → Create API Key</em> einen Schlüssel mit Recht <em>Sending access</em> für
		diese Domain erstellen. Er beginnt mit <code>re_</code> und wird nur einmal angezeigt.
	</li>
	<li>
		In Vercel unter <em>Settings → Environment Variables</em> für <strong>Production</strong> und
		<strong>Preview</strong> setzen:
		<ul class="mt-1 ml-6 list-disc space-y-1">
			<li>
				<code>RESEND_API_KEY</code> = der Schlüssel
				{#if missing.includes('RESEND_API_KEY')}<span class="text-amber-300">(fehlt)</span>{/if}
			</li>
			<li>
				<code>MAIL_FROM</code> = Absender auf der bestätigten Domain, z. B.
				<code>RepairHub &lt;hallo@repairhub.de&gt;</code>
				{#if missing.includes('MAIL_FROM')}<span class="text-amber-300">(fehlt)</span>{/if}
			</li>
		</ul>
		Für die lokale Entwicklung dieselben zwei Zeilen in<code>.env</code>.
	</li>
	<li>
		Neu deployen (Vercel liest Variablen nur beim Build/Start), dann hier „Test-E-Mail senden“.
	</li>
</ol>
<p class="mt-3 text-xs text-neutral-500">
	Links in E-Mails zeigen auf <code>{origin}</code> (Variable <code>ORIGIN</code>). Sobald der
	Versand läuft, gelten auch „Passwort vergessen“ und die Pflicht zur E-Mail-Bestätigung für neue
	Konten.
</p>
