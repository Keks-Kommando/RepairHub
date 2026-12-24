<script lang="ts">
	import { enhance } from '$app/forms';
	import { isDeleteConfirmed } from '#lib/account.ts';
	import { emailNotificationLabels, emailNotificationTypes } from '#lib/notifications.ts';
	import DownloadSimple from 'phosphor-svelte/lib/DownloadSimple';
	import InstallApp from '#lib/components/InstallApp.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const errors = $derived<Record<string, string>>(form?.errors ?? {});
	const saved = $derived(form && 'saved' in form ? form.saved : null);
	const keepValues = () => (opts: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
		opts.update({ reset: false });
	let deleteWord = $state('');
</script>

<svelte:head><title>Einstellungen – RepairHub</title></svelte:head>

{#snippet error(field: string)}
	{#if errors[field]}
		<p class="mt-1 text-sm text-red-400" role="alert">{errors[field]}</p>
	{/if}
{/snippet}

{#snippet savedNote(name: string, text: string)}
	{#if saved === name}
		<span class="text-sm text-emerald-400" role="status">{text}</span>
	{/if}
{/snippet}

<div class="mx-auto max-w-2xl space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h1 class="text-3xl font-semibold tracking-tight">Einstellungen</h1>
		<a href="/profil" class="inline-flex tap text-sm font-medium text-emerald-400 hover:underline">
			Zurück zum Profil
		</a>
	</div>

	{#if !data.hasPassword}
		<form
			method="post"
			action="?/setPassword"
			use:enhance
			class="space-y-4 rounded-xl bg-surface p-6 ring-1 ring-amber-400/30"
		>
			<div>
				<h2 class="font-semibold">Passwort festlegen</h2>
				<p class="text-sm text-neutral-300">
					Du meldest dich bisher nur mit Google an. Mit einem Passwort kannst du dich auch ohne
					Google anmelden, deine E-Mail ändern, Google trennen und dein Konto löschen.
				</p>
			</div>
			<label class="block">
				<span class="text-sm font-medium">Neues Passwort</span>
				<input
					type="password"
					name="newPassword"
					required
					minlength="8"
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'setPassword'}{@render error('newPassword')}{/if}
			</label>
			<label class="block">
				<span class="text-sm font-medium">Wiederholen</span>
				<input
					type="password"
					name="confirmPassword"
					required
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'setPassword'}{@render error('confirmPassword')}{/if}
			</label>
			<button
				class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Passwort festlegen
			</button>
		</form>
	{:else}
		<form method="post" action="?/email" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
			<h2 class="font-semibold">E-Mail ändern</h2>
			<p class="text-sm text-neutral-300">Aktuell: <strong>{data.email}</strong></p>
			<label class="block">
				<span class="text-sm font-medium">Neue E-Mail</span>
				<input
					type="email"
					name="email"
					required
					autocomplete="email"
					value={form && 'email' in form ? form.email : ''}
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'email'}{@render error('email')}{/if}
			</label>
			<label class="block">
				<span class="text-sm font-medium">Aktuelles Passwort</span>
				<input
					type="password"
					name="currentPassword"
					required
					autocomplete="current-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'email'}{@render error('currentPassword')}{/if}
			</label>
			<div class="flex items-center gap-4">
				<button
					class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
				>
					E-Mail ändern
				</button>
				{@render savedNote('email', 'E-Mail geändert.')}
			</div>
		</form>

		<form method="post" action="?/password" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
			<h2 class="font-semibold">Passwort ändern</h2>
			<label class="block">
				<span class="text-sm font-medium">Aktuelles Passwort</span>
				<input
					type="password"
					name="currentPassword"
					required
					autocomplete="current-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'password'}{@render error('currentPassword')}{/if}
			</label>
			<label class="block">
				<span class="text-sm font-medium">Neues Passwort</span>
				<input
					type="password"
					name="newPassword"
					required
					minlength="8"
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				<span class="text-xs text-neutral-400">Mindestens 8 Zeichen</span>
				{#if form?.form === 'password'}{@render error('newPassword')}{/if}
			</label>
			<label class="block">
				<span class="text-sm font-medium">Neues Passwort wiederholen</span>
				<input
					type="password"
					name="confirmPassword"
					required
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if form?.form === 'password'}{@render error('confirmPassword')}{/if}
			</label>
			<div class="flex items-center gap-4">
				<button
					class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
				>
					Passwort ändern
				</button>
				{@render savedNote('password', 'Passwort geändert. Andere Geräte wurden abgemeldet.')}
			</div>
		</form>
	{/if}

	{#if data.googleEnabled || data.googleLinked}
		<section class="space-y-3 rounded-xl bg-surface p-6" id="google">
			<h2 class="font-semibold">Anmeldung mit Google</h2>
			{#if data.googleNote}
				<p
					class="rounded-md p-3 text-sm {data.googleNote.ok
						? 'bg-emerald-400/10 text-emerald-300'
						: 'bg-red-400/10 text-red-300'}"
				>
					{data.googleNote.text}
				</p>
			{/if}
			{#if data.googleLinked}
				<p class="text-sm text-neutral-300">
					<strong class="text-neutral-100">Verbunden mit Google.</strong> Du kannst dich mit Google anmelden.
				</p>
				{#if data.hasPassword}
					<form method="post" action="?/unlinkGoogle" use:enhance>
						<button class="rounded-md bg-neutral-800 px-3 py-2 font-semibold hover:bg-neutral-700">
							Google trennen
						</button>
					</form>
				{:else}
					<p class="text-sm text-neutral-400">
						Zum Trennen lege zuerst oben ein Passwort fest, sonst kämst du nicht mehr in dein Konto.
					</p>
				{/if}
				{#if form?.form === 'google' && form.message}
					<p class="text-sm text-red-400" role="alert">{form.message}</p>
				{/if}
			{:else}
				<p class="text-sm text-neutral-300">
					Verbinde dein Google-Konto (gleiche E-Mail-Adresse), dann kannst du dich auch damit
					anmelden.
				</p>
				<form method="post" action="/profil/einstellungen/google">
					<button
						class="rounded-md bg-white px-3 py-2 font-semibold text-neutral-900 hover:bg-neutral-200"
					>
						Mit Google verbinden
					</button>
				</form>
			{/if}
		</section>
	{/if}

	<form
		id="benachrichtigungen"
		method="post"
		action="?/notifications"
		use:enhance={keepValues}
		class="space-y-4 rounded-xl bg-surface p-6"
	>
		<div>
			<h2 class="font-semibold">E-Mail-Benachrichtigungen</h2>
			<p class="text-sm text-neutral-300">
				Wofür möchtest du eine E-Mail bekommen? Neue Bewertungen und erledigte Meldungen siehst du
				nur in der Glocke.
			</p>
		</div>
		<div class="space-y-2">
			{#each emailNotificationTypes as type (type)}
				<label class="flex items-start gap-2 text-sm">
					<input
						type="checkbox"
						name={type}
						checked={data.notificationPrefs[type]}
						class="mt-0.5 rounded border-edge text-emerald-400"
					/>
					{emailNotificationLabels[type]}
				</label>
			{/each}
		</div>
		<div class="flex items-center gap-4">
			<button
				class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Speichern
			</button>
			{@render savedNote('notifications', 'Gespeichert.')}
		</div>
	</form>

	<InstallApp />

	<section class="space-y-4 rounded-xl bg-surface p-6">
		<div>
			<h2 class="font-semibold">Meine Daten exportieren</h2>
			<p class="text-sm text-neutral-300">
				Alles, was wir über dich speichern, als JSON-Datei: Profil, Adresse, Anfragen mit Fotos,
				Angebote, Aufträge, Nachrichten, Bewertungen, Benachrichtigungen und Meldungen. Andere
				Personen erscheinen darin nur mit Namen. Bis zu 3 Exporte pro Tag.
			</p>
		</div>
		<form method="post" action="/profil/einstellungen/export">
			<button
				class="inline-flex items-center gap-2 rounded-md bg-neutral-800 px-3 py-2 font-semibold hover:bg-neutral-700"
			>
				<DownloadSimple size={18} /> Daten herunterladen
			</button>
		</form>
	</section>

	{#if data.canDelete}
		<section class="space-y-4 rounded-xl bg-surface p-6 ring-1 ring-red-400/30" id="konto-loeschen">
			<div>
				<h2 class="font-semibold text-red-300">Konto löschen</h2>
				<p class="text-sm text-neutral-300">
					Deine Anfragen, Angebote, Fotos, Chat-Bilder, Adresse und Anmeldedaten werden gelöscht,
					ein Auszahlungskonto bei Stripe wird geschlossen. Abgeschlossene Aufträge, Nachrichten und
					Bewertungen bleiben für die andere Seite und die Buchhaltung erhalten, aber als
					„Gelöschter Nutzer“. Das lässt sich nicht rückgängig machen.
				</p>
			</div>
			{#if data.openOrders.length}
				<div class="rounded-md bg-amber-400/10 p-4 text-sm text-amber-200">
					<p class="font-medium">Noch nicht möglich: du hast laufende Aufträge.</p>
					<p class="mt-1 text-amber-200/80">
						Bezahlte Aufträge brauchen dich, bis sie abgeschlossen sind, sonst bleibt die andere
						Seite ohne Ansprechpartner (und ohne Geld oder Gerät).
					</p>
					<ul class="mt-2 list-inside list-disc">
						{#each data.openOrders as o (o.id)}
							<li><a href="/auftraege/{o.id}" class="underline">{o.title}</a></li>
						{/each}
					</ul>
				</div>
			{:else if !data.hasPassword}
				<p class="text-sm text-neutral-400">
					Zum Löschen bestätigst du mit deinem Passwort. Lege dafür bitte zuerst oben eines fest.
				</p>
			{:else}
				<form method="post" action="?/deleteAccount" use:enhance class="space-y-3">
					<label class="block text-sm">
						<span class="text-neutral-300">Passwort</span>
						<input
							type="password"
							name="password"
							required
							autocomplete="current-password"
							class="mt-1 w-full rounded-md border-edge"
						/>
					</label>
					<label class="block text-sm">
						<span class="text-neutral-300">Zur Bestätigung <strong>LÖSCHEN</strong> eintippen</span>
						<input
							name="confirm"
							required
							autocomplete="off"
							bind:value={deleteWord}
							class="mt-1 w-full rounded-md border-edge"
						/>
					</label>
					{#if form && 'form' in form && form.form === 'delete'}
						<p class="text-sm text-red-300" role="alert">{form.message}</p>
					{/if}
					<button
						disabled={!isDeleteConfirmed(deleteWord)}
						class="rounded-md bg-red-500 px-3 py-2 font-semibold text-white hover:bg-red-400 disabled:cursor-not-allowed disabled:opacity-40"
					>
						Konto endgültig löschen
					</button>
				</form>
			{/if}
		</section>
	{/if}
</div>
