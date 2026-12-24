<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import { page } from '$app/state';
	import { formatDistance, RADIUS_OPTIONS } from '#lib/geo.ts';
	import { handoverLabels, handoverModes } from '#lib/handover.ts';
	import { formatCents } from '#lib/money.ts';
	import { handoverParamOf } from '#lib/request-filters.ts';
	import { MIN_RATING_OPTIONS, repairerSortOptions } from '#lib/repairer-filters.ts';
	import { repairerDisplayName } from '#lib/repairer-name.ts';
	import MagnifyingGlass from 'phosphor-svelte/lib/MagnifyingGlass';
	import MapPin from 'phosphor-svelte/lib/MapPin';
	import SealCheck from 'phosphor-svelte/lib/SealCheck';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const f = $derived(data.filters);

	/** The same search, showing listings or repairers. */
	function showUrl(show: 'leistungen' | 'reparateure') {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a throwaway copy for building a link
		const params = new URLSearchParams(page.url.search);
		if (show === 'reparateure') params.set('zeige', 'reparateure');
		else params.delete('zeige');
		if (show === 'reparateure' && params.get('sortierung') === 'relevanz')
			params.delete('sortierung');
		const query = params.toString();
		return query ? `?${query}` : page.url.pathname;
	}

	const defaultSort = $derived(f.q && f.show === 'leistungen' ? 'relevanz' : 'bewertung');
	const sortChoices = $derived(
		Object.entries(repairerSortOptions).filter(
			([value]) =>
				value !== defaultSort && (value !== 'relevanz' || (f.q && f.show === 'leistungen'))
		)
	);
	const count = $derived(f.show === 'leistungen' ? data.listings.length : data.repairers.length);
</script>

<svelte:head><title>Reparateur finden – RepairHub</title></svelte:head>

<div class="mb-6 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-3xl font-semibold tracking-tight">Reparateur finden</h1>
	<nav class="flex rounded-lg bg-surface p-1 text-sm" aria-label="Ergebnisse">
		{#each [['leistungen', 'Leistungen'], ['reparateure', 'Reparateure']] as const as [show, label] (show)}
			<a
				href={showUrl(show)}
				aria-current={f.show === show ? 'page' : undefined}
				data-sveltekit-reset="false"
				class="inline-flex tap rounded-md px-3 py-1 font-semibold {f.show === show
					? 'bg-raised text-neutral-100'
					: 'text-neutral-300 hover:text-neutral-100'}"
			>
				{label}
			</a>
		{/each}
	</nav>
</div>

<form method="get" class="mb-6 space-y-2" data-sveltekit-reset="false">
	{#if f.show === 'reparateure'}<input type="hidden" name="zeige" value="reparateure" />{/if}
	<div class="flex flex-wrap gap-2">
		<input
			type="search"
			name="q"
			value={f.q}
			placeholder="Suchen, z. B. Displaytausch, Fahrrad, Name …"
			aria-label="Suchbegriff"
			class="min-w-0 flex-1 rounded-md border-edge"
		/>
		<select
			name="kategorie"
			value={f.categorySlug}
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
			value={f.plz}
			inputmode="numeric"
			pattern={'[0-9]{5}'}
			maxlength="5"
			placeholder="PLZ"
			aria-label="PLZ"
			class="w-24 rounded-md border-edge"
		/>
		<select
			name="umkreis"
			value={f.radiusKm ?? ''}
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
				checked={!f.includeShipping}
				class="rounded border-edge text-emerald-400"
			/>
			Versand-Angebote außerhalb ausblenden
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
						checked={f.handoverModes.includes(mode)}
						class="rounded border-edge text-emerald-400"
					/>
					{handoverLabels[mode]}
				</label>
			{/each}
		</fieldset>
		<select
			name="bewertung"
			value={f.minRating ?? ''}
			aria-label="Mindestbewertung"
			class="rounded-md border-edge"
		>
			<option value="">Jede Bewertung</option>
			{#each MIN_RATING_OPTIONS as r (r)}
				<option value={r}>ab {r.toLocaleString('de-DE')} Sternen</option>
			{/each}
		</select>
		<select
			name="art"
			value={f.kind === 'private' ? 'privat' : f.kind === 'business' ? 'gewerblich' : ''}
			aria-label="Privat oder gewerblich"
			class="rounded-md border-edge"
		>
			<option value="">Privat und gewerblich</option>
			<option value="privat">Nur privat</option>
			<option value="gewerblich">Nur gewerblich</option>
		</select>
		<select
			name="sortierung"
			value={f.sort === defaultSort ? '' : f.sort}
			aria-label="Sortierung"
			class="rounded-md border-edge"
		>
			<option value="">{repairerSortOptions[defaultSort]}</option>
			{#each sortChoices as [value, label] (value)}
				<option {value}>{label}</option>
			{/each}
		</select>
		<button
			class="ml-auto rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Suchen
		</button>
	</div>
	{#if data.locationError}
		<p class="text-sm text-red-400" role="alert">{data.locationError}</p>
	{:else if data.origin}
		<p class="text-xs text-neutral-400">
			Entfernungen ab {data.origin.plz}
			{data.origin.city} (Mitte der PLZ, ungefähr).
			{#if f.radiusKm && f.includeShipping}
				Angebote mit Versand werden auch von weiter weg angezeigt.
			{/if}
		</p>
	{/if}
</form>

{#snippet kindBadge(kind: string)}
	{#if kind === 'business'}
		<span class="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
			<SealCheck size={14} weight="fill" /> Gewerblich
		</span>
	{/if}
{/snippet}

{#snippet place(city: string | null, distanceKm: number | null)}
	{#if city || distanceKm !== null}
		<span class="flex items-center gap-1">
			<MapPin size={14} weight="bold" class="text-neutral-500" />
			{city ?? ''}{distanceKm !== null ? ` · ${formatDistance(distanceKm)}` : ''}
		</span>
	{/if}
{/snippet}

<h2 class="sr-only">Ergebnisse</h2>
<p class="sr-only" role="status">
	{count}
	{f.show === 'leistungen'
		? count === 1
			? 'Leistung'
			: 'Leistungen'
		: count === 1
			? 'Reparateur'
			: 'Reparateure'} gefunden
</p>

{#if count === 0}
	<EmptyState
		icon={MagnifyingGlass}
		title={f.show === 'leistungen' ? 'Keine passenden Leistungen' : 'Keine passenden Reparateure'}
		text="Versuch einen größeren Umkreis, eine andere Kategorie oder weniger Filter."
		action={{ href: '/reparateure', label: 'Filter zurücksetzen' }}
	/>
{:else if f.show === 'leistungen'}
	<ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="listing-results">
		{#each data.listings as l (l.id)}
			<li>
				<a
					href="/leistungen/{l.id}"
					class="flex h-full flex-col overflow-hidden rounded-xl bg-surface hover:bg-raised"
				>
					<div class="aspect-[16/9] bg-raised">
						{#if l.coverUrl}
							<!-- Cards are up to ~24rem wide: the 384 px thumbnail where it is enough, else the photo. -->
							<img
								src={l.coverThumbUrl ?? l.coverUrl}
								srcset={l.coverThumbUrl
									? `${l.coverThumbUrl} 384w, ${l.coverUrl} 1600w`
									: undefined}
								sizes="(min-width: 1024px) 22rem, (min-width: 640px) 45vw, 92vw"
								alt=""
								class="size-full object-cover"
								loading="lazy"
							/>
						{/if}
					</div>
					<div class="flex flex-1 flex-col gap-1 p-4">
						<div class="text-xs font-medium text-emerald-400">{l.categoryName}</div>
						<h3 class="font-semibold">{l.title}</h3>
						<div class="font-semibold text-neutral-100">
							{l.priceFromCents ? `ab ${formatCents(l.priceFromCents)}` : 'Preis auf Anfrage'}
						</div>
						<div
							class="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 text-sm text-neutral-300"
						>
							<span class="font-medium text-neutral-100"
								>{repairerDisplayName({ ...l, name: l.repairerName })}</span
							>
							{@render kindBadge(l.kind)}
							<Stars rating={l.ratingAverage} count={l.ratingCount} emptyText="Neu" />
						</div>
						<div class="flex flex-wrap gap-x-3 text-sm text-neutral-400">
							{@render place(l.repairerCity, l.distanceKm)}
							<span>{l.handoverModes.map((m) => handoverLabels[m]).join(', ')}</span>
						</div>
					</div>
				</a>
			</li>
		{/each}
	</ul>
{:else}
	<ul class="grid gap-3 sm:grid-cols-2" data-testid="repairer-results">
		{#each data.repairers as r (r.id)}
			<li>
				<a
					href="/reparateure/{r.id}"
					class="flex h-full items-start gap-4 rounded-xl bg-surface p-4 hover:bg-raised"
				>
					<Avatar name={r.name} image={r.image} />
					<div class="min-w-0 flex-1 space-y-1">
						<div class="flex flex-wrap items-center gap-x-2">
							<h3 class="font-semibold">{r.name}</h3>
							{@render kindBadge(r.kind)}
						</div>
						{#if r.companyName}<div class="text-sm text-neutral-300">{r.companyName}</div>{/if}
						<Stars rating={r.ratingAverage} count={r.ratingCount} emptyText="Neu" />
						<div class="flex flex-wrap gap-x-3 text-sm text-neutral-400">
							{@render place(r.city, r.distanceKm)}
							<span>{r.handoverModes.map((m) => handoverLabels[m]).join(', ')}</span>
						</div>
						<div class="text-sm text-neutral-300">
							{r.listingCount === 0
								? 'Noch keine Leistungen'
								: `${r.listingCount} ${r.listingCount === 1 ? 'Leistung' : 'Leistungen'}`}{r.lowestPriceCents
								? ` · ab ${formatCents(r.lowestPriceCents)}`
								: ''}
						</div>
					</div>
				</a>
			</li>
		{/each}
	</ul>
{/if}
