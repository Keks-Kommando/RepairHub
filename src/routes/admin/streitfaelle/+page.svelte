<script lang="ts">
	import { disputeDecisionLabels, disputeReasonLabels } from '#lib/disputes.ts';
	import { formatCents } from '#lib/money.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const tabs = [
		{ href: '/admin/streitfaelle', label: 'Offen', view: 'open' },
		{ href: '/admin/streitfaelle?ansicht=entschieden', label: 'Entschieden', view: 'resolved' }
	] as const;
	const date = (d: Date) => d.toLocaleDateString('de-DE');
</script>

<svelte:head><title>Streitfälle – Admin – RepairHub</title></svelte:head>

<h1 class="text-3xl font-semibold tracking-tight">Streitfälle</h1>
<p class="mt-2 max-w-2xl text-neutral-400">
	Aufträge, bei denen der Auftraggeber ein Problem gemeldet hat. Bis zur Entscheidung ruhen die
	automatische Bestätigung und die Auszahlung.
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

{#if !data.disputes.length}
	<p class="mt-6 rounded-xl bg-surface p-6 text-neutral-400">
		{data.view === 'open' ? 'Keine offenen Streitfälle.' : 'Noch nichts entschieden.'}
	</p>
{:else}
	<ul class="mt-4 divide-y divide-edge rounded-xl bg-surface">
		{#each data.disputes as d (d.id)}
			<li>
				<a
					href="/admin/streitfaelle/{d.id}"
					class="grid gap-1 p-4 text-sm hover:bg-raised sm:grid-cols-[1fr_auto]"
				>
					<div>
						<div class="font-medium">{d.requestTitle}</div>
						<div class="text-neutral-400">
							{d.customerName} gegen {d.repairerName} · {disputeReasonLabels[d.reason]} ·
							{d.statements}
							{d.statements === 1 ? 'Stellungnahme' : 'Stellungnahmen'}
						</div>
					</div>
					<div class="text-right text-neutral-400 tabular-nums">
						{formatCents(d.priceCents)}
						<div class="text-xs">
							{#if d.decision}
								{disputeDecisionLabels[d.decision]} · {d.decidedAt ? date(d.decidedAt) : ''}
							{:else}
								seit {date(d.createdAt)}
							{/if}
						</div>
					</div>
				</a>
			</li>
		{/each}
	</ul>
{/if}
