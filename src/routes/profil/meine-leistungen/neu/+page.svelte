<script lang="ts">
	import { enhance } from '$app/forms';
	import ListingFormFields from '#lib/components/ListingFormFields.svelte';
	import type { Photo } from '#lib/components/PhotoPicker.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const values = $derived(
		form?.values ?? {
			title: '',
			categoryId: '',
			description: '',
			priceFrom: '',
			// One mode offered? Then that's the obvious choice.
			handoverModes: data.allowedModes.length === 1 ? [...data.allowedModes] : [],
			isActive: true
		}
	);
	const errors = $derived<Record<string, string>>(form?.errors ?? {});

	let photos = $state<Photo[]>([]);
	let busy = $state(false);
</script>

<svelte:head><title>Leistung anlegen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-2xl">
	<a href="/profil/meine-leistungen" class="text-sm text-neutral-400 hover:text-neutral-100"
		>← Meine Leistungen</a
	>
	<h1 class="mt-2 mb-6 text-3xl font-semibold tracking-tight">Leistung anlegen</h1>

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
			{busy ? 'Fotos werden hochgeladen …' : 'Leistung speichern'}
		</button>
	</form>
</div>
