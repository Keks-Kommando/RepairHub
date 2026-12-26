<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ReviewList from '#lib/components/ReviewList.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import { handoverLabels } from '#lib/handover.ts';
	import MapPin from 'phosphor-svelte/lib/MapPin';
	import SealCheck from 'phosphor-svelte/lib/SealCheck';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const r = $derived(data.repairer);
	const memberSince = $derived(
		r.createdAt.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
	);
	const usesRadius = $derived(r.handoverModes.some((m) => m === 'dropoff' || m === 'onsite'));
	import ReportButton from '#lib/components/ReportButton.svelte';
	import { formatCents } from '#lib/money.ts';
</script>

<svelte:head><title>{r.name} – Reparateur – RepairHub</title></svelte:head>

<div class="space-y-8">
	{#if r.bannedAt}
		<p class="rounded-lg bg-red-400/10 p-4 text-sm text-red-300">
			Gesperrt seit {r.bannedAt.toLocaleDateString('de-DE')}. Nur Admins sehen dieses Profil.
		</p>
	{/if}

	<section class="flex flex-wrap items-center gap-6 rounded-xl bg-surface p-6">
		<Avatar name={r.name} image={r.image} size="lg" />
		<div class="min-w-0 flex-1">
			<div class="mb-1 text-xs font-medium text-emerald-400">Reparateur</div>
			<h1 class="text-3xl font-semibold tracking-tight">{r.name}</h1>
			{#if !data.isOwn}
				<ReportButton targetType="user" targetId={r.id} />
			{/if}
			{#if r.kind === 'business'}
				<div class="mt-1 flex flex-wrap items-center gap-2 text-sm text-neutral-300">
					<span
						class="inline-flex items-center gap-1 rounded-md bg-emerald-400/10 px-2 py-0.5 text-xs font-semibold text-emerald-300"
					>
						<SealCheck size={14} weight="fill" />
						Gewerblich
					</span>
					{#if r.companyName}<span class="min-w-0 hyphens-auto">{r.companyName}</span>{/if}
				</div>
			{/if}
			<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-300">
				{#if r.city}
					<span class="flex items-center gap-1">
						<MapPin size={14} weight="bold" class="text-neutral-500" />
						{r.city}
					</span>
				{/if}
				<span>Mitglied seit {memberSince}</span>
			</div>
		</div>
		<dl class="grid grid-cols-2 gap-6 text-sm">
			<div>
				<dt class="text-neutral-400">Reparaturen</dt>
				<dd class="text-2xl font-semibold tabular-nums">{r.completedOrders}</dd>
			</div>
			<div>
				<dt class="text-neutral-400">Bewertung</dt>
				<dd class="mt-1.5">
					<Stars rating={data.rating.average} count={data.rating.count} emptyText="Noch keine" />
				</dd>
			</div>
		</dl>
	</section>

	<!-- Two columns: "Über mich", the service listings (#33) and reviews; facts on the side. -->
	<div class="grid gap-8 lg:grid-cols-[1fr_18rem]">
		<div class="space-y-8">
			<section>
				<h2 class="mb-2 text-lg font-semibold">Erfahrung und Leistungen</h2>
				{#if r.description}
					<p class="whitespace-pre-line text-neutral-200">{r.description}</p>
				{:else}
					<p class="text-neutral-400">Noch keine Beschreibung.</p>
				{/if}
			</section>

			<section>
				<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
					<h2 class="text-lg font-semibold">Leistungen ({data.listings.length})</h2>
					{#if data.isOwn}
						<a
							href="/profil/meine-leistungen"
							class="text-sm font-medium text-emerald-400 hover:underline">Leistungen verwalten</a
						>
					{/if}
				</div>
				{#if data.listings.length}
					<ul class="grid gap-3 sm:grid-cols-2" data-testid="repairer-listings">
						{#each data.listings as l (l.id)}
							<li>
								<a
									href="/leistungen/{l.id}"
									class="flex h-full items-center gap-3 rounded-xl bg-surface p-3 hover:bg-raised"
								>
									<div class="size-16 shrink-0 overflow-hidden rounded-md bg-raised">
										{#if l.coverUrl}
											<img
												src={l.coverThumbUrl ?? l.coverUrl}
												alt=""
												class="size-full object-cover"
												loading="lazy"
											/>
										{/if}
									</div>
									<div class="min-w-0">
										<div class="font-medium">{l.title}</div>
										<div class="text-sm text-neutral-300">
											{l.categoryName} ·
											{l.priceFromCents
												? `ab ${formatCents(l.priceFromCents)}`
												: 'Preis auf Anfrage'}
										</div>
									</div>
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-neutral-400">Noch keine Leistungen angelegt.</p>
				{/if}
			</section>

			<section>
				<h2 class="mb-3 text-lg font-semibold">
					Bewertungen als Reparateur ({data.reviews.length})
				</h2>
				{#if form?.message}
					<p class="mb-3 rounded-md bg-red-400/10 p-3 text-sm text-red-400" role="alert">
						{form.message}
					</p>
				{/if}
				<ReviewList reviews={data.reviews} isAdmin={data.isAdmin} />
			</section>
		</div>

		<aside class="space-y-6">
			<section class="rounded-xl bg-surface p-5">
				<h2 class="mb-3 text-sm font-semibold text-neutral-300">Kategorien</h2>
				{#if r.categories.length}
					<ul class="flex flex-wrap gap-2">
						{#each r.categories as cat (cat.id)}
							<li>
								<a
									href="/anfragen?kategorie={cat.slug}"
									class="block rounded-md bg-raised px-2 py-1 text-sm hover:bg-edge"
								>
									{cat.name}
								</a>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-neutral-400">Keine angegeben.</p>
				{/if}
			</section>

			<section class="rounded-xl bg-surface p-5">
				<h2 class="mb-3 text-sm font-semibold text-neutral-300">Übergabe</h2>
				{#if r.handoverModes.length}
					<ul class="space-y-1 text-sm">
						{#each r.handoverModes as mode (mode)}
							<li>{handoverLabels[mode]}</li>
						{/each}
					</ul>
				{:else}
					<p class="text-sm text-neutral-400">Keine angegeben.</p>
				{/if}
				{#if usesRadius && r.serviceRadiusKm}
					<p class="mt-3 text-sm text-neutral-300">
						Abgabe und Vor-Ort-Service im Umkreis von {r.serviceRadiusKm} km{r.city
							? ` um ${r.city}`
							: ''}.
					</p>
				{/if}
			</section>

			<div class="flex flex-col gap-2 text-sm">
				<a
					href="/nutzer/{r.id}"
					class="inline-flex tap font-medium text-emerald-400 hover:underline"
				>
					Allgemeines Profil ansehen
				</a>
				{#if data.isOwn}
					<a href="/profil" class="font-medium text-emerald-400 hover:underline">
						Reparateur-Profil bearbeiten
					</a>
				{/if}
			</div>
		</aside>
	</div>
</div>
