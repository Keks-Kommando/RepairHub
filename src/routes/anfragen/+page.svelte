<script lang="ts">
	import EmptyState from '#lib/components/EmptyState.svelte';
	import CardsThree from 'phosphor-svelte/lib/CardsThree';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import { page } from '$app/state';
	import RequestCard from '#lib/components/RequestCard.svelte';
	import RequestMap from '#lib/components/RequestMap.svelte';
	import { RADIUS_OPTIONS } from '#lib/geo.ts';
	import { handoverLabels, handoverModes } from '#lib/handover.ts';
	import { handoverParamOf, sortOptions } from '#lib/request-filters.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	/** The same search in the other view. */
	function viewUrl(view: 'liste' | 'karte') {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a throwaway copy for building a link
		const params = new URLSearchParams(page.url.search);
		if (view === 'karte') params.set('ansicht', 'karte');
		else params.delete('ansicht');
		const query = params.toString();
		return query ? `?${query}` : page.url.pathname;
	}

	const defaultSort = $derived(data.filters.q ? 'relevanz' : 'neu');
	const withoutLocation = $derived(data.requests.filter((r) => r.lat === null).length);
</script>

<svelte:head><title>Reparaturanfragen – RepairHub</title></svelte:head>

<div class="mb-6 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-3xl font-semibold tracking-tight">Reparaturanfragen</h1>
	<div class="ml-auto flex items-center gap-3 text-sm">
		<!-- Swipe through the same search, one card at a time (#62). -->
		<a
			href="/anfragen/swipe{page.url.search}"
			class="inline-flex tap items-center gap-1 rounded-md bg-raised px-3 py-1.5 font-semibold hover:bg-edge"
		>
			<CardsThree size={16} weight="duotone" class="text-emerald-400" />
			Durchswipen
		</a>
		{#if page.data.user}
			<a href="/anfragen/merkliste" class="tap font-medium text-neutral-300 hover:text-neutral-100"
				>Merkliste</a
			>
		{/if}
	</div>
	<nav class="flex rounded-lg bg-surface p-1 text-sm" aria-label="Ansicht">
		{#each [['liste', 'Liste'], ['karte', 'Karte']] as const as [view, label] (view)}
			<a
				href={viewUrl(view)}
				aria-current={data.view === view ? 'page' : undefined}
				data-sveltekit-reset="false"
				class="inline-flex tap rounded-md px-3 py-1 font-semibold {data.view === view
					? 'bg-raised text-neutral-100'
					: 'text-neutral-300 hover:text-neutral-100'}"
			>
				{label}
			</a>
		{/each}
	</nav>
</div>

<form method="get" class="mb-6 space-y-2" data-sveltekit-reset="false">
	{#if data.view === 'karte'}<input type="hidden" name="ansicht" value="karte" />{/if}
	<div class="flex flex-wrap gap-2">
		<input
			aria-label="Anfragen durchsuchen"
			type="search"
			name="q"
			value={data.filters.q}
			placeholder="Suchen, z. B. Display, Reißverschluss …"
			class="min-w-0 flex-1 rounded-md border-edge"
		/>
		<select
			name="kategorie"
			value={data.filters.categorySlug}
			aria-label="Kategorie"
			class="rounded-md border-edge"
		>
			<option value="">Alle Kategorien</option>
			{#each data.categories as cat (cat.id)}
				<option value={cat.slug}>{cat.name}</option>
				{#each cat.children as child (child.id)}
					<option value={child.slug}>&nbsp;&nbsp;{child.name}</option>
				{/each}
			{/each}
		</select>
	</div>
	<div class="flex flex-wrap items-center gap-2">
		<input
			name="plz"
			value={data.filters.plz}
			inputmode="numeric"
			pattern={'[0-9]{5}'}
			maxlength="5"
			placeholder="PLZ"
			aria-label="PLZ"
			class="w-24 rounded-md border-edge"
		/>
		<select
			name="umkreis"
			value={data.filters.radiusKm ?? ''}
			aria-label="Umkreis"
			class="rounded-md border-edge"
		>
			<option value="">Überall</option>
			{#each RADIUS_OPTIONS as km (km)}
				<option value={km}>Umkreis {km} km</option>
			{/each}
		</select>
		<label class="flex items-center gap-2 text-sm text-neutral-300">
			<input
				type="checkbox"
				name="versand"
				value="nein"
				checked={!data.filters.includeShipping}
				class="rounded border-edge text-emerald-400"
			/>
			Versand-Anfragen außerhalb ausblenden
		</label>
	</div>
	<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
		<fieldset class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-neutral-300">
			<legend class="sr-only">Übergabe</legend>
			{#each handoverModes as mode (mode)}
				<label class="flex items-center gap-2">
					<input
						type="checkbox"
						name="uebergabe"
						value={handoverParamOf[mode]}
						checked={data.filters.handoverModes.includes(mode)}
						class="rounded border-edge text-emerald-400"
					/>
					{handoverLabels[mode]}
				</label>
			{/each}
		</fieldset>
		<div class="flex items-center gap-2 text-sm text-neutral-300">
			<span aria-hidden="true">Budget</span>
			<input
				name="budget-von"
				value={data.filters.budgetMin}
				inputmode="decimal"
				placeholder="von €"
				aria-label="Budget von (Euro)"
				class="w-20 rounded-md border-edge"
			/>
			<span aria-hidden="true">–</span>
			<input
				name="budget-bis"
				value={data.filters.budgetMax}
				inputmode="decimal"
				placeholder="bis €"
				aria-label="Budget bis (Euro)"
				class="w-20 rounded-md border-edge"
			/>
		</div>
		{#if data.view === 'liste'}
			<!-- The default order has an empty value, so it isn't pinned in the URL: a new search
			     term then still sorts by best match. -->
			<select
				name="sortierung"
				value={data.filters.sort === defaultSort ? '' : data.filters.sort}
				aria-label="Sortierung"
				class="rounded-md border-edge"
			>
				<option value="">{sortOptions[defaultSort]}</option>
				{#each Object.entries(sortOptions) as [value, label] (value)}
					{#if value !== defaultSort && value !== 'relevanz'}
						<option {value}>{label}</option>
					{/if}
				{/each}
			</select>
		{:else if data.filters.sort !== defaultSort}
			<!-- The map has no order, but keep the choice for switching back to the list. -->
			<input type="hidden" name="sortierung" value={data.filters.sort} />
		{/if}
		<button
			class="ml-auto rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Anfragen anzeigen
		</button>
	</div>
	{#if data.filterError}
		<p class="text-sm text-red-400" role="alert">{data.filterError}</p>
	{/if}
	{#if data.locationError}
		<p class="text-sm text-red-400" role="alert">{data.locationError}</p>
	{:else if data.origin}
		<p class="text-xs text-neutral-400">
			Entfernungen ab {data.origin.plz}
			{data.origin.city} (Mitte der PLZ).
			{#if data.filters.radiusKm && data.filters.includeShipping}
				Anfragen mit Versand werden auch von weiter weg angezeigt.
			{/if}
		</p>
	{/if}
</form>

{#if data.view === 'karte'}
	<RequestMap requests={data.requests} origin={data.origin} radiusKm={data.filters.radiusKm} />
	<p class="mt-2 text-sm text-neutral-400" role="status">
		{data.requests.length === 0
			? 'Keine passenden Anfragen gefunden.'
			: `${data.requests.length} ${data.requests.length === 1 ? 'Anfrage' : 'Anfragen'}`}
		{#if withoutLocation}
			· {withoutLocation} ohne Ortsangabe nicht auf der Karte
		{/if}
		· Positionen sind ungefähr (Mitte der PLZ).
	</p>
{:else if data.requests.length}
	<h2 class="sr-only">Ergebnisse</h2>
	<p class="sr-only" role="status">
		{data.requests.length}
		{data.requests.length === 1 ? 'Anfrage' : 'Anfragen'} gefunden
	</p>
	<div class="grid gap-3 sm:grid-cols-2">
		{#each data.requests as request (request.id)}
			<RequestCard {request} />
		{/each}
	</div>
{:else}
	<EmptyState
		icon={MagnifyingGlass}
		title="Keine passenden Anfragen"
		text="Versuch einen größeren Umkreis, eine andere Kategorie oder einen kürzeren Suchbegriff."
		action={{ href: '/anfragen', label: 'Filter zurücksetzen' }}
	/>
{/if}
