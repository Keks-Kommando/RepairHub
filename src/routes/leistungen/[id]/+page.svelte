<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ReportButton from '#lib/components/ReportButton.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import { handoverLabels } from '#lib/handover.ts';
	import { formatCents } from '#lib/money.ts';
	import { sizeAttrs } from '#lib/photo-sizes.ts';
	import { repairerDisplayName } from '#lib/repairer-name.ts';
	import MapPin from 'phosphor-svelte/lib/MapPin';
	import PaperPlaneTilt from 'phosphor-svelte/lib/PaperPlaneTilt';
	import SealCheck from 'phosphor-svelte/lib/SealCheck';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const l = $derived(data.listing);
	const shownName = $derived(repairerDisplayName({ ...l, name: l.repairerName }));

	let activePhoto = $state(0);
	const photo = $derived(l.photos[activePhoto] ?? l.photos[0]);
</script>

<svelte:head><title>{l.title} – RepairHub</title></svelte:head>

<div class="grid gap-8 lg:grid-cols-[1fr_20rem]">
	<article class="min-w-0 space-y-6">
		{#if !l.isPublic}
			<p class="rounded-md bg-amber-400/10 p-3 text-sm text-amber-300">
				{#if l.hiddenAt}
					Von Admins ausgeblendet.
				{:else if l.repairerBannedAt}
					Der Reparateur ist gesperrt.
				{:else}
					Pausiert oder Reparateur-Profil aus.
				{/if}
				Nur du{data.isOwn ? '' : ' (als Admin)'} siehst diese Leistung.
			</p>
		{/if}

		<div>
			<a
				href="/reparateure?kategorie={l.categorySlug}"
				class="text-sm font-medium text-emerald-400 hover:underline">{l.categoryName}</a
			>
			<h1 class="mt-1 text-3xl font-semibold tracking-tight">{l.title}</h1>
			<div class="mt-2 text-xl font-semibold" data-testid="listing-price">
				{l.priceFromCents ? `ab ${formatCents(l.priceFromCents)}` : 'Preis auf Anfrage'}
			</div>
			{#if !data.isOwn}
				<div class="mt-1 text-sm"><ReportButton targetType="listing" targetId={l.id} /></div>
			{/if}
		</div>

		{#if photo}
			<div>
				<img
					src={photo.url}
					alt="Beispielfoto {activePhoto + 1} zu {l.title}"
					{...sizeAttrs(photo)}
					class="max-h-[28rem] w-full rounded-md bg-raised object-contain"
				/>
				{#if l.photos.length > 1}
					<div class="mt-2 flex flex-wrap gap-2">
						{#each l.photos as p, i (p.path)}
							<button
								type="button"
								onclick={() => (activePhoto = i)}
								aria-label="Foto {i + 1} anzeigen"
								aria-pressed={i === activePhoto}
								class="size-16 overflow-hidden rounded-md ring-2 {i === activePhoto
									? 'ring-emerald-400'
									: 'ring-transparent'}"
							>
								<img src={p.thumbUrl} alt="" class="size-full object-cover" />
							</button>
						{/each}
					</div>
				{/if}
			</div>
		{/if}

		<section>
			<h2 class="mb-2 text-lg font-semibold">Beschreibung</h2>
			<p class="whitespace-pre-line text-neutral-200">{l.description}</p>
		</section>

		<section>
			<h2 class="mb-2 text-lg font-semibold">Übergabe</h2>
			<ul class="flex flex-wrap gap-2">
				{#each l.handoverModes as mode (mode)}
					<li class="rounded-md bg-raised px-2 py-1 text-sm">{handoverLabels[mode]}</li>
				{/each}
			</ul>
			{#if l.serviceRadiusKm && l.handoverModes.some((m) => m !== 'shipping')}
				<p class="mt-2 text-sm text-neutral-300">
					Abgabe und Vor-Ort-Service im Umkreis von {l.serviceRadiusKm} km{l.repairerCity
						? ` um ${l.repairerCity}`
						: ''}.
				</p>
			{/if}
		</section>
	</article>

	<aside class="space-y-4">
		<a
			href="/reparateure/{l.repairerId}"
			class="flex items-center gap-4 rounded-xl bg-surface p-5 hover:bg-raised"
		>
			<Avatar name={shownName} image={l.repairerImage} />
			<div class="min-w-0">
				<div class="font-semibold">{shownName}</div>
				{#if l.kind === 'business'}
					<div class="flex items-center gap-1 text-xs font-semibold text-emerald-300">
						<SealCheck size={14} weight="fill" />
						Gewerblich
					</div>
				{/if}
				{#if l.repairerCity}
					<div class="flex items-center gap-1 text-sm text-neutral-300">
						<MapPin size={14} weight="bold" class="text-neutral-500" />
						{l.repairerCity}
					</div>
				{/if}
				<div class="mt-1">
					<Stars
						rating={l.ratingAverage}
						count={l.ratingCount}
						emptyText="Noch keine Bewertungen"
					/>
				</div>
			</div>
		</a>

		{#if data.isOwn}
			<a
				href="/profil/meine-leistungen/{l.id}"
				class="flex w-full items-center justify-center rounded-md bg-raised py-2 font-semibold hover:bg-edge"
			>
				Leistung bearbeiten
			</a>
		{:else if l.isPublic}
			<a
				href="/anfragen/neu?leistung={l.id}"
				class="flex w-full items-center justify-center gap-2 rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				<PaperPlaneTilt size={18} weight="bold" />
				Anfrage an diesen Reparateur senden
			</a>
			<p class="text-xs text-neutral-400">
				Nur {shownName} sieht deine Anfrage und kann dir ein Angebot schicken.
			</p>
		{/if}
	</aside>
</div>
