<script lang="ts">
	// What the super admin has to do for "Mit Google anmelden" (#12). Shown on Admin → Einrichtung.
	let { missing, redirectUris }: { missing: string[]; redirectUris: string[] } = $props();
</script>

<ol class="list-inside list-decimal space-y-2 text-sm text-neutral-300">
	<li>
		<a href="https://console.cloud.google.com/" class="underline" target="_blank" rel="noreferrer"
			>Google Cloud Console</a
		> öffnen und ein Projekt anlegen (z. B. „RepairHub“).
	</li>
	<li>
		<em>APIs &amp; Dienste → OAuth-Zustimmungsbildschirm</em> (Google Auth Platform → Branding):
		Nutzertyp <strong>Extern</strong>, App-Name „RepairHub“, Support-E-Mail. Solange die App im
		Status <em>Testen</em> ist, unter <em>Zielgruppe → Testnutzer</em> die Google-Adressen der
		Tester eintragen (nur sie können sich dann anmelden). Bereiche: <code>email</code>,
		<code>profile</code>, <code>openid</code> reichen.
	</li>
	<li>
		<em>Clients → Client erstellen → OAuth-Client-ID</em>, Typ <strong>Webanwendung</strong>. Unter
		<em>Autorisierte Weiterleitungs-URIs</em>
		genau diese eintragen:
		<ul class="mt-1 ml-6 list-disc space-y-1">
			{#each redirectUris as uri (uri)}
				<li><code class="break-all select-all">{uri}</code></li>
			{/each}
		</ul>
		<span class="text-xs text-neutral-500">
			Produktion, Preview-Branch <code>testing</code> und dieser Server. Lokal zusätzlich
			<code>http://localhost:5173/api/auth/callback/google</code>.
		</span>
	</li>
	<li>
		Client-ID und Clientschlüssel in Vercel unter <em>Settings → Environment Variables</em> für
		<strong>Production</strong> und <strong>Preview</strong> setzen:
		<ul class="mt-1 ml-6 list-disc space-y-1">
			<li>
				<code>GOOGLE_CLIENT_ID</code> (endet auf <code>.apps.googleusercontent.com</code>)
				{#if missing.includes('GOOGLE_CLIENT_ID')}<span class="text-amber-300">(fehlt)</span>{/if}
			</li>
			<li>
				<code>GOOGLE_CLIENT_SECRET</code> (beginnt mit <code>GOCSPX-</code>)
				{#if missing.includes('GOOGLE_CLIENT_SECRET')}<span class="text-amber-300">(fehlt)</span
					>{/if}
			</li>
		</ul>
		Für die lokale Entwicklung dieselben zwei Zeilen in<code>.env</code>.
	</li>
	<li>Neu deployen. Dann erscheint „Mit Google anmelden“ auf /anmelden und /registrieren.</li>
</ol>
