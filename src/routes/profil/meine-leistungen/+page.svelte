<script lang="ts">
	import { enhance } from '$app/forms';
	import ConfirmButton from '#lib/components/ConfirmButton.svelte';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { handoverLabels } from '#lib/handover.ts';
	import { formatCents } from '#lib/money.ts';
	import Plus from 'phosphor-svelte/lib/Plus';
	import Toolbox from 'phosphor-svelte/lib/Toolbox';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const now = new Date();

	const canAdd = $derived(data.profileEnabled && data.listings.length < data.maxListings);
</script>

{#snippet badge(label: string, tone: string)}
	<span class="inline-block rounded-sm px-2 py-0.5 text-xs font-medium {tone}">{label}</span>
{/snippet}

<svelte:head><title>Meine Leistungen – RepairHub</title></svelte:head>

<div class="space-y-8">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<div>
			<h1 class="text-3xl font-semibold tracking-tight">Meine Leistungen</h1>
			<p class="mt-1 text-neutral-300">
				Biete feste Reparaturen an. Kundschaft findet sie unter
				<a href="/reparateure" class="text-emerald-400 underline underline-offset-2">Reparateure</a> und
				kann dir direkt eine Anfrage schicken.
			</p>
		</div>
		{#if canAdd}
			<a
				href="/profil/meine-leistungen/neu"
				class="flex tap items-center gap-2 rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				<Plus size={16} weight="bold" />
				Leistung anlegen
			</a>
		{/if}
	</div>

	{#if !data.profileEnabled}
		<p class="rounded-md bg-amber-400/10 p-3 text-sm text-amber-300">
			Schalte zuerst dein <a href="/profil" class="underline">Reparateur-Profil</a> ein, um Leistungen
			anzubieten. Solange es aus ist, sind deine Leistungen für niemanden sichtbar.
		</p>
	{/if}

	{#if form?.message}
		<p class="rounded-md bg-red-400/10 p-3 text-sm text-red-400" role="alert">{form.message}</p>
	{/if}

	<section>
		{#if data.listings.length}
			<ul class="space-y-2">
				{#each data.listings as l (l.id)}
					<li
						class="flex flex-wrap items-center gap-4 rounded-xl bg-surface p-4"
						data-testid="own-listing"
					>
						<div class="size-16 shrink-0 overflow-hidden rounded-md bg-raised">
							{#if l.coverUrl}
								<img src={l.coverThumbUrl ?? l.coverUrl} alt="" class="size-full object-cover" />
							{/if}
						</div>
						<div class="min-w-0 flex-1">
							<a href="/leistungen/{l.id}" class="font-medium hover:underline">{l.title}</a>
							<div class="text-sm text-neutral-300">
								{l.categoryName} ·
								{l.priceFromCents ? `ab ${formatCents(l.priceFromCents)}` : 'Preis auf Anfrage'} ·
								{l.handoverModes.map((m) => handoverLabels[m]).join(', ')}
							</div>
							<div class="mt-1">
								{#if l.hiddenAt}
									{@render badge('Von Admins ausgeblendet', 'bg-red-400/10 text-red-300')}
								{:else if l.isActive}
									{@render badge('Aktiv', 'bg-emerald-400/10 text-emerald-300')}
								{:else}
									{@render badge('Pausiert', 'bg-raised text-neutral-400')}
								{/if}
							</div>
						</div>
						<div class="flex flex-wrap items-center gap-2 text-sm">
							<form method="post" action="?/toggle" use:enhance>
								<input type="hidden" name="id" value={l.id} />
								<input type="hidden" name="active" value={String(!l.isActive)} />
								<button class="tap rounded-md bg-raised px-3 py-1.5 font-medium hover:bg-edge">
									{l.isActive ? 'Pausieren' : 'Aktivieren'}
								</button>
							</form>
							<a
								href="/profil/meine-leistungen/{l.id}"
								class="tap rounded-md bg-raised px-3 py-1.5 font-medium hover:bg-edge">Bearbeiten</a
							>
							<form method="post" action="?/delete" use:enhance>
								<input type="hidden" name="id" value={l.id} />
								<ConfirmButton
									label="Löschen"
									message="Leistung „{l.title}“ mit allen Fotos löschen? Direktanfragen dazu bleiben erhalten."
									class="tap rounded-md bg-raised px-3 py-1.5 font-medium text-red-400 hover:bg-edge"
								/>
							</form>
						</div>
					</li>
				{/each}
			</ul>
		{:else}
			<EmptyState
				icon={Toolbox}
				title="Noch keine Leistungen"
				text="Leg an, was du reparierst, z. B. „Displaytausch“ mit Preis ab X €. Dann können dich Kunden direkt anfragen."
				action={data.profileEnabled
					? { href: '/profil/meine-leistungen/neu', label: 'Erste Leistung anlegen' }
					: undefined}
			/>
		{/if}
	</section>

	<section>
		<h2 class="mb-3 text-lg font-semibold">Direktanfragen an mich</h2>
		{#if data.directRequests.length}
			<ul class="space-y-2" data-testid="direct-requests">
				{#each data.directRequests as r (r.id)}
					{@const open = r.status === 'open' && r.expiresAt > now}
					<li>
						<a
							href="/anfragen/{r.id}"
							class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface p-4 hover:bg-raised"
						>
							<div class="min-w-0">
								<div class="font-medium">{r.title}</div>
								<div class="text-sm text-neutral-300">
									von {r.customerName} · {r.createdAt.toLocaleDateString('de-DE')}
								</div>
							</div>
							{#if r.quoted}
								{@render badge('Angebot gesendet', 'bg-emerald-400/10 text-emerald-300')}
							{:else if open}
								{@render badge('Wartet auf dein Angebot', 'bg-amber-400/15 text-amber-300')}
							{:else}
								{@render badge('Geschlossen', 'bg-raised text-neutral-400')}
							{/if}
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="text-sm text-neutral-400">
				Noch keine. Wenn jemand über eine deiner Leistungen anfragt, siehst du es hier.
			</p>
		{/if}
	</section>
</div>
