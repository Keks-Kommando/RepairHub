<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import FormResult from '#lib/components/admin/FormResult.svelte';
	import Robot from 'phosphor-svelte/lib/Robot';
	import ArrowSquareOut from 'phosphor-svelte/lib/ArrowSquareOut';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const tabs = [
		{ href: '/admin/meldungen', label: 'Offen', view: 'open' },
		{ href: '/admin/meldungen?ansicht=erledigt', label: 'Erledigt', view: 'done' }
	] as const;

	const date = (d: Date) => d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
	const button =
		'rounded-md px-3 py-1.5 text-sm font-semibold transition-colors duration-300 active:scale-[0.98]';
</script>

<svelte:head><title>Meldungen – Admin – RepairHub</title></svelte:head>

<h1 class="text-3xl font-semibold tracking-tight">Meldungen</h1>
<p class="mt-2 max-w-2xl text-neutral-400">
	Von Nutzern gemeldete Anfragen, Profile, Bewertungen und Nachrichten, dazu Chat-Nachrichten, die
	vor einer Buchung nach Kontaktdaten aussahen (automatisch). Eine Aktion erledigt alle offenen
	Meldungen zum selben Inhalt; die Meldenden werden benachrichtigt.
</p>

<nav class="mt-6 flex gap-1" aria-label="Ansicht">
	{#each tabs as tab (tab.view)}
		<a
			href={tab.href}
			aria-current={data.view === tab.view ? 'page' : undefined}
			class="inline-flex tap rounded-md px-3 py-1.5 text-sm font-medium {data.view === tab.view
				? 'bg-raised text-neutral-100'
				: 'text-neutral-400 hover:text-neutral-100'}"
		>
			{tab.label}
		</a>
	{/each}
</nav>

<div class="mt-4"><FormResult {form} /></div>

{#if !data.reports.length}
	<p class="mt-6 rounded-xl bg-surface p-6 text-neutral-400">
		{data.view === 'open' ? 'Keine offenen Meldungen.' : 'Noch nichts erledigt.'}
	</p>
{:else}
	<ul class="mt-4 space-y-4">
		{#each data.reports as r (r.id)}
			<li class="rounded-xl bg-surface p-5">
				<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
					<span class="rounded-sm bg-raised px-2 py-0.5 text-xs font-medium">{r.targetLabel}</span>
					<span class="rounded-sm bg-red-400/10 px-2 py-0.5 text-xs font-medium text-red-300">
						{r.reasonLabel}
					</span>
					{#if r.system}
						<span class="inline-flex items-center gap-1 text-xs text-neutral-400">
							<Robot size={14} weight="bold" /> automatisch
						</span>
					{:else}
						<span class="text-neutral-400">
							von
							<a href="/admin/nutzer/{r.reporterId}" class="hover:underline">{r.reporterName}</a>
						</span>
					{/if}
					<time class="text-neutral-500 tabular-nums">{date(r.createdAt)}</time>
					{#if r.status === 'open' && r.sameTarget > 1}
						<span class="text-xs text-amber-300">{r.sameTarget} offene Meldungen dazu</span>
					{/if}
				</div>

				<div class="mt-3 rounded-lg bg-raised p-4">
					<div class="flex flex-wrap items-center gap-2 font-medium">
						{r.target.title}
						{#if r.target.href}
							<a
								href={r.target.href}
								target="_blank"
								class="inline-flex tap justify-center text-emerald-400 hover:text-emerald-300"
								aria-label="Öffnen"
							>
								<ArrowSquareOut size={16} weight="bold" />
							</a>
						{/if}
						{#if 'hidden' in r.target && r.target.hidden}
							<span class="text-xs text-neutral-400">(ausgeblendet)</span>
						{/if}
						{#if r.target.offender?.banned}
							<span class="text-xs text-red-300">({r.target.offender.name} ist gesperrt)</span>
						{/if}
					</div>
					{#if r.target.text}
						<p class="mt-1 line-clamp-4 text-sm whitespace-pre-line text-neutral-300">
							{r.target.text}
						</p>
					{/if}
				</div>
				{#if r.details}
					<p class="mt-3 text-sm whitespace-pre-line text-neutral-300">„{r.details}“</p>
				{/if}

				{#if r.status === 'open'}
					<form
						method="post"
						action="?/resolve"
						use:enhance={() =>
							async ({ update }) => {
								await update();
								await invalidate('app:reports');
							}}
						class="mt-4 space-y-3"
					>
						<input type="hidden" name="reportId" value={r.id} />
						<label class="block">
							<span class="text-sm font-medium">Notiz (geht an die Meldenden)</span>
							<input
								name="note"
								maxlength="1000"
								placeholder="Optional"
								class="mt-1 w-full rounded-md border-edge text-sm"
							/>
						</label>
						<div class="flex flex-wrap gap-2">
							{#if r.target.canHide}
								<button
									name="action"
									value="hide"
									class="{button} bg-amber-400 text-neutral-950 hover:bg-amber-300"
								>
									{r.targetType === 'request' ? 'Anfrage ausblenden' : 'Bewertung ausblenden'}
								</button>
							{/if}
							{#if r.target.offender && !r.target.offender.banned}
								<button
									name="action"
									value="ban"
									class="{button} bg-red-400 text-neutral-950 hover:bg-red-300"
								>
									{r.target.offender.name} sperren
								</button>
							{/if}
							<button name="action" value="resolve" class="{button} bg-raised hover:bg-edge">
								Erledigt
							</button>
							<button
								name="action"
								value="dismiss"
								class="{button} text-neutral-300 hover:bg-raised"
							>
								Kein Verstoß
							</button>
						</div>
					</form>
				{:else}
					<p class="mt-3 text-sm text-neutral-400">
						<span class="font-medium text-neutral-200">{r.resolutionAction}</span>
						{#if r.resolvedAt}· {date(r.resolvedAt)}{/if}
						{#if r.resolutionNote}· „{r.resolutionNote}“{/if}
					</p>
				{/if}
			</li>
		{/each}
	</ul>
{/if}
