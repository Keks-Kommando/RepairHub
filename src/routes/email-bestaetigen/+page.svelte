<script lang="ts">
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>E-Mail bestätigen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-md rounded-xl bg-surface p-8 text-center">
	{#if data.state === 'verified'}
		<CheckCircle size={40} weight="duotone" class="mx-auto text-emerald-400" />
		<h1 class="mt-4 text-2xl font-semibold tracking-tight">E-Mail bestätigt</h1>
		<p class="mt-3 text-neutral-300">
			Danke! Du kannst jetzt Anfragen stellen, Angebote schicken und Nachrichten schreiben.
		</p>
		<a
			href="/anfragen"
			class="mt-6 inline-block rounded-md bg-emerald-400 px-4 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Zu den Anfragen
		</a>
	{:else}
		<h1 class="text-2xl font-semibold tracking-tight">Link ungültig</h1>
		<p class="mt-3 text-neutral-300">
			{data.state === 'missing'
				? 'Dem Link fehlt etwas. Öffne ihn bitte direkt aus der E-Mail.'
				: 'Der Link ist abgelaufen oder ungültig.'}
			Angemeldet kannst du über den Hinweis oben einen neuen anfordern.
		</p>
		{#if form && 'resent' in form}
			<p class="mt-3 text-sm text-emerald-300" role="status">{form.resent}</p>
		{/if}
	{/if}
</div>
