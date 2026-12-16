<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import PlzCityFields from '#lib/components/PlzCityFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const errors = $derived<Record<string, string>>(
		(form && 'errors' in form ? (form.errors as Record<string, string>) : undefined) ?? {}
	);
	const values = $derived<Record<string, string>>(
		(form && 'values' in form ? (form.values as Record<string, string>) : undefined) ?? {}
	);
	const next = $derived(page.url.searchParams.get('redirectTo') ?? '/');
</script>

<svelte:head><title>Willkommen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-md">
	<h1 class="mb-2 text-3xl font-semibold tracking-tight">Willkommen bei RepairHub!</h1>
	<p class="mb-6 text-neutral-300">
		Noch zwei Angaben: unter welchem Namen dich andere sehen, und deine PLZ, damit wir dir Anfragen
		und Reparateure in deiner Nähe zeigen.
	</p>
	<form method="post" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
		<label class="block">
			<span class="text-sm font-medium">Anzeigename</span>
			<input
				name="name"
				required
				autocomplete="name"
				value={values.name ?? data.name}
				class="mt-1 w-full rounded-md border-edge"
			/>
			<span class="mt-1 block text-xs text-neutral-500">
				Öffentlich sichtbar, z. B. „Anna K.“ – nicht unbedingt dein voller Name.
			</span>
			{#if errors.name}<span class="text-sm text-red-400">{errors.name}</span>{/if}
		</label>
		<div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
			<PlzCityFields
				plz={values.plz ?? data.plz}
				city={values.city ?? data.city}
				required
				plzError={errors.plz}
				cityError={errors.city}
			/>
		</div>
		<button
			class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Los geht's
		</button>
	</form>
	<p class="mt-4 text-center text-sm">
		<a href={next} class="text-neutral-400 hover:underline">Später</a>
	</p>
</div>
