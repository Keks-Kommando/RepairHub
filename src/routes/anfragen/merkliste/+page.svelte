<script lang="ts">
	// The Merkliste (#63): saved requests with one compact quote form each, sent together. Every
	// quote is checked and sent like one from the request page; each gets its own result.
	import { enhance } from '$app/forms';
	import BookmarkSimple from 'phosphor-svelte/lib/BookmarkSimple';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import { batchFieldName, type BatchResult, type RawQuote } from '#lib/batch-quotes.ts';
	import { fieldAria } from '#lib/field-aria.ts';
	import { handoverLabels } from '#lib/handover.ts';
	import { formatCents } from '#lib/money.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	type Result = BatchResult & { title: string };
	const results = $derived(
		form && 'results' in form ? ((form.results ?? []) as Result[]) : ([] as Result[])
	);
	const resultOf = (id: string) => results.find((r) => r.requestId === id);
	const sent = $derived(results.filter((r) => r.status === 'sent'));
	const sendable = $derived(data.saved.filter((s) => s.quotable && !s.hasOpenQuote));
	let busy = $state(false);

	/** The values typed last time (after an error), else empty. */
	function valuesOf(id: string): RawQuote | null {
		const r = resultOf(id);
		return r && r.status !== 'sent' ? r.values : null;
	}
	function errorsOf(id: string): Record<string, string> {
		const r = resultOf(id);
		return r?.status === 'invalid' ? r.errors : {};
	}
	const errId = (field: string, id: string) => `err-${field}-${id}`;
</script>

<svelte:head><title>Merkliste – RepairHub</title></svelte:head>

{#snippet fieldError(field: string, id: string)}
	{@const message = errorsOf(id)[field]}
	{#if message}
		<p id={errId(field, id)} class="mt-1 text-sm text-red-400" role="alert">{message}</p>
	{/if}
{/snippet}

<div class="mb-6 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-3xl font-semibold tracking-tight">Merkliste</h1>
	<a href="/anfragen/swipe" class="tap text-sm font-medium text-emerald-400 hover:underline"
		>Weiter durchswipen</a
	>
</div>

<div role="status" aria-live="polite" data-testid="batch-summary">
	{#if form && 'summary' in form && form.summary}
		<p class="mb-4 rounded-lg bg-raised p-3 text-sm font-medium">{form.summary}</p>
	{/if}
</div>
{#if sent.length}
	<ul class="mb-6 space-y-1 text-sm" aria-label="Gesendete Angebote">
		{#each sent as r (r.requestId)}
			<li class="flex items-center gap-2 text-emerald-300">
				<CheckCircle size={16} weight="fill" />
				<a href="/anfragen/{r.requestId}" class="hover:underline">{r.title}</a>: gesendet
			</li>
		{/each}
	</ul>
{/if}
{#if form && 'message' in form && form.message}
	<p class="mb-4 text-sm text-red-400" role="alert">{form.message}</p>
{/if}

{#if data.needsPayoutSetup && data.saved.length}
	<p class="mb-6 rounded-lg border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
		Richte zuerst <a href="/profil/auszahlungen" class="font-medium underline">Auszahlungen</a> ein, damit
		wir dir das Geld überweisen können. Danach kannst du hier Angebote abgeben.
	</p>
{/if}

{#if data.saved.length}
	<form
		method="post"
		action="?/send"
		use:enhance={() => {
			busy = true;
			return async ({ update }) => {
				await update({ reset: false });
				busy = false;
			};
		}}
		class="space-y-4"
	>
		{#each data.saved as s (s.id)}
			{@const values = valuesOf(s.id)}
			{@const result = resultOf(s.id)}
			<fieldset class="rounded-xl bg-surface p-4" data-testid="saved-request">
				<legend class="sr-only">Angebot für „{s.title}“</legend>
				<div class="flex items-start gap-3">
					{#if s.coverUrl}
						<img
							src={s.coverUrl}
							alt=""
							width="56"
							height="56"
							class="size-14 shrink-0 rounded-lg object-cover"
						/>
					{:else}
						<div
							class="flex size-14 shrink-0 items-center justify-center rounded-lg bg-raised text-neutral-600"
							aria-hidden="true"
						>
							<Wrench size={22} weight="duotone" />
						</div>
					{/if}
					<div class="min-w-0 flex-1">
						<div class="text-xs font-medium text-emerald-400">{s.categoryName}</div>
						<h2 class="font-semibold">
							<a href="/anfragen/{s.id}" class="hover:underline">{s.title}</a>
						</h2>
						<p class="text-sm text-neutral-400">
							{s.plz}
							{s.city}{#if s.budgetCents}
								· bis ca. {formatCents(s.budgetCents)}{/if}
						</p>
					</div>
					<!-- Its own form (below), so Enter in a field still sends the quotes. -->
					<button
						form="unsave-{s.id}"
						class="tap shrink-0 text-sm text-neutral-400 hover:text-red-400"
						aria-label="„{s.title}“ von der Merkliste entfernen"
					>
						Entfernen
					</button>
				</div>

				{#if result?.status === 'error'}
					<p class="mt-3 text-sm text-red-400" role="alert">Nicht gesendet: {result.message}</p>
				{/if}

				{#if !s.quotable}
					<p class="mt-3 text-sm text-amber-300">Diese Anfrage nimmt keine Angebote mehr an.</p>
				{:else if s.hasOpenQuote}
					<p class="mt-3 text-sm text-neutral-400">
						Du hast schon ein offenes Angebot für diese Anfrage.
					</p>
				{:else}
					<label class="mt-3 flex items-center gap-2 text-sm font-medium">
						<input
							type="checkbox"
							name="send"
							value={s.id}
							checked={!result || result.status !== 'sent'}
							disabled={data.needsPayoutSetup}
							class="rounded border-edge text-emerald-400"
						/>
						Angebot mitsenden
					</label>
					<div class="mt-3 grid gap-3 sm:grid-cols-[8rem_7rem_1fr]">
						<label class="block">
							<span class="text-sm font-medium">Preis (gesamt)</span>
							<div class="mt-1 flex items-center gap-2">
								<input
									name={batchFieldName('price', s.id)}
									inputmode="decimal"
									maxlength="12"
									placeholder="89"
									value={values?.price ?? ''}
									class="w-full rounded-md border-edge"
									{...fieldAria(errorsOf(s.id).price, errId('price', s.id))}
								/>
								<span class="text-neutral-300">€</span>
							</div>
							{@render fieldError('price', s.id)}
						</label>
						<label class="block">
							<span class="text-sm font-medium">Dauer</span>
							<div class="mt-1 flex items-center gap-2">
								<input
									name={batchFieldName('estimatedDays', s.id)}
									type="number"
									min="1"
									max="90"
									value={values?.estimatedDays ?? ''}
									class="w-full rounded-md border-edge"
									{...fieldAria(errorsOf(s.id).estimatedDays, errId('estimatedDays', s.id))}
								/>
								<span class="text-neutral-300">Tage</span>
							</div>
							{@render fieldError('estimatedDays', s.id)}
						</label>
						<fieldset>
							<legend class="text-sm font-medium">Übergabe</legend>
							<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
								{#each s.handoverModes as mode, i (mode)}
									<label class="flex items-center gap-2">
										<input
											type="radio"
											name={batchFieldName('handoverMode', s.id)}
											value={mode}
											checked={values ? values.handoverMode === mode : i === 0}
											class="border-edge text-emerald-400"
										/>
										{handoverLabels[mode]}
									</label>
								{/each}
							</div>
							{@render fieldError('handoverMode', s.id)}
						</fieldset>
					</div>
					{#if s.handoverModes.includes('shipping')}
						<label class="mt-2 flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								name={batchFieldName('includesReturnShipping', s.id)}
								checked={values?.includesReturnShipping ?? false}
								class="rounded border-edge text-emerald-400"
							/>
							Rückversand im Preis enthalten (nur bei Versand)
						</label>
					{/if}
					<label class="mt-3 block">
						<span class="text-sm font-medium">Nachricht</span>
						<textarea
							name={batchFieldName('message', s.id)}
							rows="2"
							maxlength="2000"
							placeholder="Was wirst du machen? Hast du Rückfragen?"
							class="mt-1 w-full rounded-md border-edge"
							{...fieldAria(errorsOf(s.id).message, errId('message', s.id))}
							>{values?.message ?? ''}</textarea
						>
						{@render fieldError('message', s.id)}
					</label>
				{/if}
			</fieldset>
		{/each}

		{#if sendable.length && !data.needsPayoutSetup}
			<p class="text-xs text-neutral-400">
				Jedes Angebot ist 7 Tage gültig. Nur angehakte Anfragen werden gesendet.
			</p>
			<button
				disabled={busy}
				class="w-full rounded-md bg-emerald-400 py-3 font-semibold text-neutral-950 hover:bg-emerald-300 disabled:opacity-60"
			>
				{busy ? 'Wird gesendet …' : 'Angebote senden'}
			</button>
		{/if}
	</form>
	{#each data.saved as s (s.id)}
		<form id="unsave-{s.id}" method="post" action="?/unsave" use:enhance hidden>
			<input type="hidden" name="requestId" value={s.id} />
		</form>
	{/each}
{:else}
	<EmptyState
		icon={BookmarkSimple}
		title="Deine Merkliste ist leer"
		text="Merk dir Anfragen beim Durchswipen und schick dann mehrere Angebote auf einmal."
		action={{ href: '/anfragen/swipe', label: 'Anfragen durchswipen' }}
	/>
{/if}
