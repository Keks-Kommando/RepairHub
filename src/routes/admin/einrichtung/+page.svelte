<script lang="ts">
	import { enhance } from '$app/forms';
	import Warning from 'phosphor-svelte/lib/Warning';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import MailSetupSteps from '#lib/components/MailSetupSteps.svelte';
	import GoogleSetupSteps from '#lib/components/GoogleSetupSteps.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const statusLabels = {
		pending: 'wartet',
		sending: 'wird gesendet',
		sent: 'gesendet',
		skipped: 'nicht gesendet',
		failed: 'Fehler'
	} as const;
	const statusClass = {
		pending: 'text-neutral-300',
		sending: 'text-neutral-300',
		sent: 'text-emerald-300',
		skipped: 'text-amber-300',
		failed: 'text-red-300'
	} as const;
	const time = (d: Date) =>
		d.toLocaleString('de-DE', {
			day: '2-digit',
			month: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Berlin'
		});
</script>

<svelte:head><title>Einrichtung – Admin – RepairHub</title></svelte:head>

<div class="space-y-6">
	<h1 class="text-2xl font-semibold tracking-tight">Einrichtung</h1>
	<p class="text-sm text-neutral-400">
		Dienste, die einen Schlüssel brauchen. Ohne sie läuft RepairHub weiter, nur ohne diese Funktion.
	</p>

	<h2 class="pt-2 text-lg font-semibold">Zahlungen</h2>

	<section
		class="flex flex-wrap items-center gap-4 rounded-xl bg-surface p-6 {data.payments.off
			? 'ring-1 ring-amber-400/40'
			: ''}"
	>
		{#if data.payments.off}
			<Warning size={28} weight="duotone" class="shrink-0 text-amber-300" />
		{:else}
			<CheckCircle size={28} weight="duotone" class="shrink-0 text-emerald-400" />
		{/if}
		<div class="flex-1 text-sm">
			<p class="font-semibold">
				{data.payments.off ? 'Zahlungen sind ausgeschaltet' : 'Zahlungen sind eingeschaltet'}
			</p>
			<p class="text-neutral-400">
				{#if data.payments.off}
					„Jetzt bezahlen“ überspringt Stripe: der Auftrag gilt sofort als bezahlt, es wird nichts
					abgebucht, erstattet oder ausgezahlt. Gut für Vorführungen.
				{:else if data.payments.stripeEnabled}
					Kunden zahlen über Stripe Checkout.
				{:else}
					Stripe ist auf diesem Server nicht eingerichtet, Zahlungen werden ohnehin übersprungen.
				{/if}
			</p>
		</div>
		<form method="post" action="?/payments" use:enhance>
			<input type="hidden" name="off" value={data.payments.off ? 'false' : 'true'} />
			<button
				class={data.payments.off
					? 'rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300'
					: 'rounded-md bg-amber-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-amber-300'}
			>
				{data.payments.off ? 'Zahlungen einschalten' : 'Zahlungen ausschalten'}
			</button>
		</form>
	</section>

	<h2 class="pt-2 text-lg font-semibold">E-Mail-Versand</h2>

	{#if data.configured}
		<section class="flex flex-wrap items-center gap-4 rounded-xl bg-surface p-6">
			<CheckCircle size={28} weight="duotone" class="text-emerald-400" />
			<div class="flex-1 text-sm">
				<p class="font-semibold">E-Mail-Versand ist eingerichtet</p>
				<p class="text-neutral-400">Absender: <code>{data.sender}</code></p>
				<p class="text-neutral-400">
					Aktiv: Benachrichtigungen, „Passwort vergessen“ und E-Mail-Bestätigung für neue Konten
					(ältere Konten gelten als bestätigt).
				</p>
			</div>
			<form method="post" action="?/test" use:enhance>
				<button
					class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
				>
					Test-E-Mail senden
				</button>
			</form>
		</section>
	{:else}
		<section class="space-y-4 rounded-xl bg-surface p-6 ring-1 ring-amber-400/40">
			<div class="flex items-start gap-3">
				<Warning size={24} weight="duotone" class="shrink-0 text-amber-300" />
				<div>
					<h2 class="font-semibold">E-Mail-Versand ist nicht eingerichtet</h2>
					<p class="text-sm text-neutral-300">
						Es fehlt: <code>{data.missing.join(', ')}</code>. Bis dahin wird keine E-Mail
						verschickt; alles, was verschickt worden wäre, steht unten. Passwort zurücksetzen geht
						nur über „Temporäres Passwort“ bei Admin → Nutzer, und neue Konten müssen ihre E-Mail
						nicht bestätigen.
					</p>
				</div>
			</div>
			<MailSetupSteps missing={data.missing} origin={data.origin} />
			<button
				disabled
				class="cursor-not-allowed rounded-md bg-neutral-800 px-3 py-2 font-semibold text-neutral-500"
				title="Erst nach der Einrichtung möglich"
			>
				Test-E-Mail senden
			</button>
		</section>
	{/if}

	{#if form && 'done' in form}
		<p class="rounded-md bg-emerald-400/10 p-3 text-sm text-emerald-300" role="status">
			{form.done}
		</p>
	{:else if form && 'message' in form}
		<p class="rounded-md bg-red-400/10 p-3 text-sm text-red-300" role="alert">{form.message}</p>
	{/if}

	<h2 class="pt-2 text-lg font-semibold">Google-Anmeldung</h2>
	{#if data.google.enabled}
		<section class="space-y-3 rounded-xl bg-surface p-6 text-sm">
			<div class="flex items-center gap-4">
				<CheckCircle size={28} weight="duotone" class="text-emerald-400" />
				<p class="font-semibold">Google-Anmeldung ist eingerichtet</p>
			</div>
			<p class="text-neutral-400">In der Google Cloud Console eingetragene Weiterleitungs-URIs:</p>
			<ul class="ml-6 list-disc text-neutral-300">
				{#each data.google.redirectUris as uri (uri)}
					<li><code class="break-all select-all">{uri}</code></li>
				{/each}
			</ul>
		</section>
	{:else}
		<section class="space-y-4 rounded-xl bg-surface p-6 ring-1 ring-amber-400/40">
			<div class="flex items-start gap-3">
				<Warning size={24} weight="duotone" class="shrink-0 text-amber-300" />
				<div>
					<h3 class="font-semibold">Google-Anmeldung ist nicht eingerichtet</h3>
					<p class="text-sm text-neutral-300">
						Es fehlt: <code>{data.google.missing.join(', ')}</code>. Bis dahin ist der Button „Mit
						Google anmelden“ ausgeblendet; Anmelden mit E-Mail und Passwort geht wie immer.
					</p>
				</div>
			</div>
			<GoogleSetupSteps missing={data.google.missing} redirectUris={data.google.redirectUris} />
		</section>
	{/if}

	<section class="rounded-xl bg-surface p-6">
		<div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
			<h2 class="font-semibold">Postausgang</h2>
			<p class="text-xs text-neutral-500">
				{#each Object.entries(data.outbox.counts) as [status, n], i (status)}
					{i ? ' · ' : ''}{n}
					{statusLabels[status as keyof typeof statusLabels]}
				{/each}
				· Einträge werden nach 30 Tagen gelöscht
			</p>
		</div>
		{#if data.outbox.rows.length}
			<ul class="divide-y divide-edge text-sm">
				{#each data.outbox.rows as mail (mail.id)}
					<li class="py-2">
						<details>
							<summary class="flex cursor-pointer flex-wrap items-baseline gap-x-3">
								<span class="w-24 text-neutral-500 tabular-nums">{time(mail.createdAt)}</span>
								<span class="min-w-0 flex-1 truncate">{mail.subject}</span>
								<span class="text-neutral-400">{mail.toAddress}</span>
								<span class={statusClass[mail.status]}>{statusLabels[mail.status]}</span>
							</summary>
							<div class="mt-2 space-y-2 pl-24 text-xs">
								<p class="text-neutral-500">
									{mail.kind}{mail.reason ? ` · ${mail.reason}` : ''}
								</p>
								<pre
									class="max-h-64 overflow-auto rounded-md bg-neutral-900 p-3 whitespace-pre-wrap text-neutral-300">{mail.textBody}</pre>
							</div>
						</details>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-neutral-400">Noch keine E-Mails.</p>
		{/if}
	</section>
</div>
