<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import RequestCard from '#lib/components/RequestCard.svelte';
	import ReviewList from '#lib/components/ReviewList.svelte';
	import Stars from '#lib/components/Stars.svelte';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const profile = $derived(data.profile);
	const memberSince = $derived(
		profile.createdAt.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })
	);
	import ReportButton from '#lib/components/ReportButton.svelte';
</script>

<svelte:head><title>{profile.name} – RepairHub</title></svelte:head>

<div class="space-y-8">
	{#if profile.bannedAt}
		<p class="rounded-lg bg-red-400/10 p-4 text-sm text-red-300">
			Gesperrt seit {profile.bannedAt.toLocaleDateString('de-DE')}. Nur Admins sehen dieses Profil.
			<a href="/admin/nutzer?q={encodeURIComponent(profile.name)}" class="font-medium underline">
				In der Nutzerverwaltung öffnen
			</a>
		</p>
	{/if}
	<section class="flex flex-wrap items-center gap-6 rounded-xl bg-surface p-6">
		<Avatar name={profile.name} image={profile.image} size="lg" />
		<div class="min-w-0 flex-1">
			<h1 class="text-3xl font-semibold tracking-tight">{profile.name}</h1>
			<div class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-300">
				{#if profile.city}
					<span>{profile.plz} {profile.city}</span>
				{/if}
				<span>Mitglied seit {memberSince}</span>
				{#if !data.isOwn}
					<ReportButton targetType="user" targetId={profile.id} />
				{/if}
			</div>
			<div class="mt-2 grid gap-1 text-sm text-neutral-300 sm:grid-cols-2">
				<div>
					<strong class="text-neutral-100">{profile.completedAsRepairer}</strong>
					{profile.completedAsRepairer === 1 ? 'Reparatur' : 'Reparaturen'} durchgeführt
					{#if data.ratings.asRepairer.count}
						<div>
							<Stars
								rating={data.ratings.asRepairer.average}
								count={data.ratings.asRepairer.count}
							/>
							als Reparateur
						</div>
					{/if}
				</div>
				<div>
					<strong class="text-neutral-100">{profile.completedAsCustomer}</strong>
					{profile.completedAsCustomer === 1 ? 'Auftrag' : 'Aufträge'} als Auftraggeber
					{#if data.ratings.asCustomer.count}
						<div>
							<Stars
								rating={data.ratings.asCustomer.average}
								count={data.ratings.asCustomer.count}
							/>
							als Auftraggeber
						</div>
					{/if}
				</div>
			</div>
		</div>
		<div class="flex flex-col items-start gap-2">
			{#if data.isRepairer}
				<a
					href="/reparateure/{profile.id}"
					class="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm font-semibold hover:bg-edge"
				>
					<Wrench size={16} weight="bold" class="text-emerald-400" />
					Reparateur-Profil
				</a>
			{/if}
			{#if data.isOwn}
				<a href="/profil" class="text-sm font-medium text-emerald-400 hover:underline">
					Profil bearbeiten
				</a>
			{/if}
		</div>
	</section>

	<section>
		<h2 class="mb-2 text-lg font-semibold">Über mich</h2>
		{#if profile.bio}
			<p class="whitespace-pre-line text-neutral-200">{profile.bio}</p>
		{:else}
			<p class="text-neutral-400">Noch keine Beschreibung.</p>
		{/if}
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold">Bewertungen ({data.reviews.length})</h2>
		{#if form?.message}
			<p class="mb-3 rounded-md bg-red-400/10 p-3 text-sm text-red-400" role="alert">
				{form.message}
			</p>
		{/if}
		<ReviewList reviews={data.reviews} isAdmin={data.isAdmin} />
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold">Offene Anfragen</h2>
		{#if data.openRequests.length}
			<div class="grid gap-3 sm:grid-cols-2">
				{#each data.openRequests as request (request.id)}
					<RequestCard {request} />
				{/each}
			</div>
		{:else}
			<p class="text-neutral-400">Keine offenen Anfragen.</p>
		{/if}
	</section>
</div>
