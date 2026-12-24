<script lang="ts">
	import { enhance } from '$app/forms';
	import RequestFormFields from '#lib/components/RequestFormFields.svelte';
	import type { Photo } from '#lib/components/PhotoPicker.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const values = $derived(
		form?.values ?? {
			title: '',
			categoryId: data.direct?.categoryId ?? '',
			description: '',
			brand: '',
			model: '',
			budget: '',
			handoverModes: data.direct?.handoverModes.length === 1 ? [...data.direct.handoverModes] : [],
			plz: data.defaultPlz,
			city: data.defaultCity,
			timeframe: ''
		}
	);
	const errors = $derived<Record<string, string>>(form?.errors ?? {});

	// Kept across failed submits: the form isn't reset, and the uploads stay valid.
	let photos = $state<Photo[]>([]);
	let busy = $state(false);
</script>

<svelte:head><title>Anfrage erstellen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-2xl">
	{#if data.direct}
		<h1 class="mb-2 text-3xl font-semibold tracking-tight">
			Anfrage an {data.direct.repairerName}
		</h1>
		<p class="mb-6 rounded-md bg-sky-400/10 p-3 text-sm text-sky-200" data-testid="direct-notice">
			Direktanfrage zur Leistung
			<a href="/leistungen/{data.direct.listingId}" class="font-medium hover:underline"
				>„{data.direct.title}“</a
			>. Nur {data.direct.repairerName} sieht sie und kann dir ein Angebot schicken; sie erscheint nicht
			in der öffentlichen Suche.
		</p>
	{:else}
		<h1 class="mb-2 text-3xl font-semibold tracking-tight">Reparaturanfrage erstellen</h1>
		<p class="mb-6 text-neutral-300">
			Beschreibe, was kaputt ist. Reparateure schicken dir daraufhin Angebote.
		</p>
	{/if}
	{#if data.listingUnavailable}
		<p class="mb-4 rounded-md bg-amber-400/10 p-3 text-sm text-amber-300">
			Diese Leistung ist nicht mehr verfügbar. Du kannst stattdessen eine öffentliche Anfrage
			stellen.
		</p>
	{/if}

	{#if !data.storageEnabled}
		<p class="mb-4 rounded-md bg-amber-400/10 p-3 text-sm text-amber-300">
			Foto-Upload ist auf diesem Server noch nicht eingerichtet (SUPABASE_URL und
			SUPABASE_SECRET_KEY fehlen). Ohne Fotos kann keine Anfrage erstellt werden.
		</p>
	{/if}

	<form
		method="post"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="space-y-5 rounded-xl bg-surface p-6"
	>
		{#if data.direct}
			<input type="hidden" name="listingId" value={data.direct.listingId} />
		{/if}
		<RequestFormFields
			categories={data.categories}
			{values}
			{errors}
			modes={data.direct?.handoverModes}
			bind:photos
			bind:busy
		/>

		{#if form?.message}
			<p class="rounded-md bg-red-400/10 p-3 text-sm text-red-400" role="alert">{form.message}</p>
		{/if}

		<button
			disabled={busy}
			class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300 disabled:opacity-50"
		>
			{busy
				? 'Fotos werden hochgeladen …'
				: data.direct
					? 'Anfrage senden'
					: 'Anfrage veröffentlichen'}
		</button>
	</form>
</div>
