<script lang="ts">
	import { enhance } from '$app/forms';
	import ListingFormFields from '#lib/components/ListingFormFields.svelte';
	import type { Photo } from '#lib/components/PhotoPicker.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const values = $derived(form?.values ?? data.values);
	const errors = $derived<Record<string, string>>(form?.errors ?? {});

	// svelte-ignore state_referenced_locally
	let photos = $state<Photo[]>(data.photos);
	let busy = $state(false);
</script>

<svelte:head><title>Leistung bearbeiten – RepairHub</title></svelte:head>

<div class="mx-auto max-w-2xl">
	<a href="/profil/meine-leistungen" class="text-sm text-neutral-400 hover:text-neutral-100"
		>← Meine Leistungen</a
	>
	<h1 class="mt-2 mb-6 text-3xl font-semibold tracking-tight">Leistung bearbeiten</h1>

	{#if data.hiddenAt}
		<p class="mb-4 rounded-md bg-red-400/10 p-3 text-sm text-red-300">
			Diese Leistung wurde nach einer Meldung von Admins ausgeblendet und ist nicht öffentlich.
		</p>
	{/if}

	<form
		method="post"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="space-y-5 rounded-xl bg-surface p-6"
	>
		<ListingFormFields
			categories={data.categories}
			allowedModes={data.allowedModes}
			{values}
			{errors}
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
			{busy ? 'Fotos werden hochgeladen …' : 'Änderungen speichern'}
		</button>
	</form>
</div>
