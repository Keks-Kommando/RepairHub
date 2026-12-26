<script lang="ts">
	import { enhance } from '$app/forms';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import type { NotificationKind } from '#lib/notification-content.ts';
	import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
	import Bell from 'phosphor-svelte/lib/Bell';
	import Flag from 'phosphor-svelte/lib/Flag';
	import Scales from 'phosphor-svelte/lib/Scales';
	import Warning from 'phosphor-svelte/lib/Warning';
	import ChatCircleText from 'phosphor-svelte/lib/ChatCircleText';
	import CheckCircle from 'phosphor-svelte/lib/CheckCircle';
	import Checks from 'phosphor-svelte/lib/Checks';
	import Clock from 'phosphor-svelte/lib/Clock';
	import CreditCard from 'phosphor-svelte/lib/CreditCard';
	import EnvelopeSimple from 'phosphor-svelte/lib/EnvelopeSimple';
	import Money from 'phosphor-svelte/lib/Money';
	import Package from 'phosphor-svelte/lib/Package';
	import Star from 'phosphor-svelte/lib/Star';
	import Tag from 'phosphor-svelte/lib/Tag';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import XCircle from 'phosphor-svelte/lib/XCircle';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const icons: Record<NotificationKind, typeof Bell> = {
		new_quote: Tag,
		direct_request: EnvelopeSimple,
		quote_accepted: CheckCircle,
		quote_rejected: XCircle,
		order_paid: CreditCard,
		order_in_progress: Wrench,
		order_repaired: Package,
		order_completed: CheckCircle,
		order_cancelled: XCircle,
		order_refunded: ArrowCounterClockwise,
		new_message: ChatCircleText,
		new_review: Star,
		payout_sent: Money,
		auto_confirm_reminder: Clock,
		report_resolved: Flag,
		dispute_opened: Warning,
		dispute_statement: Warning,
		dispute_resolved: Scales
	};

	const unreadCount = $derived(data.notifications.filter((n) => !n.readAt).length);

	/** "vor 5 Min.", "vor 3 Std.", "gestern", then the date. */
	function when(date: Date) {
		const minutes = Math.round((Date.now() - date.getTime()) / 60_000);
		if (minutes < 1) return 'gerade eben';
		if (minutes < 60) return `vor ${minutes} Min.`;
		const hours = Math.round(minutes / 60);
		if (hours < 24) return `vor ${hours} Std.`;
		if (hours < 48) return 'gestern';
		return date.toLocaleDateString('de-DE');
	}
</script>

<svelte:head><title>Benachrichtigungen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-2xl">
	<div class="mb-6 flex flex-wrap items-center justify-between gap-3">
		<h1 class="text-3xl font-semibold tracking-tight">Benachrichtigungen</h1>
		{#if unreadCount}
			<form method="post" action="?/readAll" use:enhance>
				<button
					class="flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm font-semibold hover:bg-edge"
				>
					<Checks size={16} weight="bold" class="text-emerald-400" />
					Alle als gelesen markieren
				</button>
			</form>
		{/if}
	</div>

	{#if data.notifications.length}
		<ul class="space-y-2">
			{#each data.notifications as n (n.id)}
				{@const Icon = icons[n.type]}
				<li
					class="flex items-start gap-3 rounded-xl p-4 {n.readAt
						? 'bg-surface/50'
						: 'bg-surface ring-1 ring-emerald-400/30'}"
				>
					<div
						class="flex size-9 shrink-0 items-center justify-center rounded-lg {n.readAt
							? 'bg-raised text-neutral-500'
							: 'bg-emerald-400/10 text-emerald-400'}"
					>
						<Icon size={18} weight="duotone" />
					</div>
					<a href="/benachrichtigungen/{n.id}" class="group min-w-0 flex-1">
						<div class="flex flex-wrap items-baseline gap-x-2">
							<span
								class="font-medium group-hover:underline {n.readAt
									? 'text-neutral-300'
									: 'text-neutral-100'}"
							>
								{n.title}
							</span>
							{#if n.count > 1}
								<span class="text-xs text-neutral-400">({n.count} Nachrichten)</span>
							{/if}
						</div>
						{#if n.body}
							<p class="mt-0.5 text-sm text-neutral-400">{n.body}</p>
						{/if}
						<p class="mt-1 text-xs text-neutral-500">{when(n.createdAt)}</p>
					</a>
					{#if !n.readAt}
						<form method="post" action="?/read" use:enhance>
							<input type="hidden" name="id" value={n.id} />
							<button
								class="rounded-md p-1.5 text-neutral-400 hover:bg-raised hover:text-neutral-100"
								title="Als gelesen markieren"
								aria-label="Als gelesen markieren"
							>
								<CheckCircle size={18} weight="bold" />
							</button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<EmptyState
			icon={Bell}
			title="Noch keine Benachrichtigungen"
			text="Hier erfährst du von neuen Angeboten, Nachrichten und allem, was bei deinen Aufträgen passiert."
		/>
	{/if}
</div>
