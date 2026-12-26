<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import FormResult from '#lib/components/admin/FormResult.svelte';
	import {
		disputeDecisionLabels,
		disputeDecisions,
		DISPUTE_TEXT_MAX,
		settleDispute,
		type DisputeDecision
	} from '#lib/disputes.ts';
	import { formatCents, parseEuroToCents } from '#lib/money.ts';
	import { orderStatusLabels } from '#lib/status.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const d = $derived(data.d);
	const o = $derived(d.order);

	const roleNames: Record<string, string> = {
		customer: 'Auftraggeber',
		repairer: 'Reparateur',
		admin: 'RepairHub'
	};
	const errors = $derived<Record<string, string>>(
		form && 'decisionErrors' in form ? (form.decisionErrors as Record<string, string>) : {}
	);

	let decision = $state<DisputeDecision | ''>('');
	let refund = $state('');
	// Live preview of the money, same function the server uses.
	const preview = $derived.by(() => {
		if (!decision) return null;
		try {
			return settleDispute(o, decision, parseEuroToCents(refund));
		} catch (e) {
			return e instanceof RangeError ? e.message : null;
		}
	});
	const time = (date: Date) =>
		date.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
</script>

<svelte:head><title>Streitfall – Admin – RepairHub</title></svelte:head>

<a href="/admin/streitfaelle" class="inline-flex tap text-sm text-emerald-400 hover:underline"
	>← Streitfälle</a
>
<h1 class="mt-2 text-3xl font-semibold tracking-tight">{d.requestTitle}</h1>
<p class="mt-1 text-neutral-400">
	{d.customerName} (Auftraggeber) gegen {d.repairerName} (Reparateur) · {formatCents(o.priceCents)}
	· Status: {orderStatusLabels[o.status]} ·
	<a href="/admin/auftraege/{o.id}" class="text-emerald-400 hover:underline">Auftrag</a>
</p>

<div class="mt-4"><FormResult {form} /></div>

<div class="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
	<div class="space-y-6">
		<section class="rounded-xl bg-surface p-6 text-sm">
			<h2 class="text-lg font-semibold">{d.reasonLabel}</h2>
			<p class="text-xs text-neutral-400">
				Gemeldet {time(d.dispute.createdAt)} · vorher: {orderStatusLabels[d.dispute.previousStatus]}
			</p>
			<p class="mt-3 whitespace-pre-line">{d.dispute.details}</p>

			{#if d.statements.length}
				<ol class="mt-4 space-y-3">
					{#each d.statements as st (st.id)}
						<li
							class="rounded-lg p-3 {st.authorRole === 'admin' ? 'bg-emerald-400/10' : 'bg-raised'}"
						>
							<div class="text-xs text-neutral-400">
								{roleNames[st.authorRole]} · {st.authorName ?? 'Gelöscht'} · {time(st.createdAt)}
							</div>
							<p class="mt-1 whitespace-pre-line">{st.body}</p>
						</li>
					{/each}
				</ol>
			{/if}

			{#if d.dispute.status === 'open'}
				<form
					method="post"
					action="?/statement"
					use:enhance={() =>
						async ({ update }) => {
							await update();
							await invalidateAll();
						}}
					class="mt-4 space-y-2"
				>
					<label class="block">
						<span class="font-medium">Nachfrage oder Hinweis an beide Seiten</span>
						<textarea
							name="body"
							rows="2"
							required
							maxlength={DISPUTE_TEXT_MAX}
							class="mt-1 w-full rounded-md border-edge"></textarea>
					</label>
					<button class="rounded-md bg-raised px-3 py-2 font-semibold hover:bg-edge">Senden</button>
				</form>
			{/if}
		</section>

		<section class="rounded-xl bg-surface p-6 text-sm">
			<h2 class="mb-3 text-lg font-semibold">Chat zum Auftrag</h2>
			{#if !d.chat.length}
				<p class="text-neutral-400">Kein Chat.</p>
			{:else}
				<ol class="max-h-[32rem] space-y-2 overflow-y-auto">
					{#each d.chat as m (m.id)}
						<li class="rounded-lg bg-raised p-3">
							<div class="text-xs text-neutral-400">
								{m.senderId === o.customerId ? d.customerName : d.repairerName} · {time(
									m.createdAt
								)}
							</div>
							{#if m.body}<p class="mt-1 whitespace-pre-line">{m.body}</p>{/if}
							{#if m.imageIds.length}
								<div class="mt-2 flex flex-wrap gap-2">
									{#each m.imageIds as imageId (imageId)}
										<a href="/api/chat-images/{imageId}" target="_blank">
											<img
												src="/api/chat-images/{imageId}"
												alt="Bild aus dem Chat"
												loading="lazy"
												decoding="async"
												width="96"
												height="96"
												class="size-24 rounded-md object-cover"
											/>
										</a>
									{/each}
								</div>
							{/if}
						</li>
					{/each}
				</ol>
			{/if}
		</section>
	</div>

	<aside class="space-y-6">
		<section class="rounded-xl bg-surface p-6 text-sm">
			<h2 class="mb-3 text-lg font-semibold">Geld</h2>
			<dl class="space-y-1">
				<div class="flex justify-between">
					<dt>Reparaturpreis</dt>
					<dd>{formatCents(o.priceCents)}</dd>
				</div>
				{#if o.serviceFeeCents > 0}
					<div class="flex justify-between text-neutral-400">
						<dt>Servicegebühr</dt>
						<dd>{formatCents(o.serviceFeeCents)}</dd>
					</div>
					<div class="flex justify-between font-semibold">
						<dt>Bezahlt</dt>
						<dd>{formatCents(o.priceCents + o.serviceFeeCents)}</dd>
					</div>
				{/if}
				<div class="flex justify-between text-neutral-400">
					<dt>Provision ({o.commissionRateBp / 100} %)</dt>
					<dd>{formatCents(o.commissionCents)}</dd>
				</div>
				<div class="flex justify-between text-neutral-400">
					<dt>Normale Auszahlung</dt>
					<dd>{formatCents(o.payoutCents)}</dd>
				</div>
			</dl>
			<p class="mt-3 text-xs text-neutral-400">
				{o.stripePaymentIntentId ? 'Über Stripe bezahlt (Testmodus).' : 'Ohne Stripe-Zahlung.'}
				Auszahlungskonto des Reparateurs: {d.payoutStatus ?? 'keins'}.
			</p>
		</section>

		{#if d.dispute.status === 'open' && d.dispute.decision}
			<section class="space-y-3 rounded-xl bg-surface p-6 text-sm ring-1 ring-amber-400/40">
				<h2 class="text-lg font-semibold">Entscheidung gespeichert, noch nicht ausgeführt</h2>
				<p class="font-medium">{d.decisionLabel}</p>
				<dl class="space-y-1">
					<div class="flex justify-between">
						<dt>Erstattung</dt>
						<dd>
							{formatCents(d.dispute.refundCents ?? 0)}
							{d.dispute.stripeRefundId ? '✓' : ''}
						</dd>
					</div>
					<div class="flex justify-between">
						<dt>Auszahlung</dt>
						<dd>
							{formatCents(d.dispute.payoutCents ?? 0)}
							{d.dispute.stripeTransferId ? '✓' : ''}
						</dd>
					</div>
				</dl>
				{#if d.dispute.executionError}
					<p class="rounded-md bg-red-400/10 p-3 text-red-300">{d.dispute.executionError}</p>
				{/if}
				<form
					method="post"
					action="?/retry"
					use:enhance={() =>
						async ({ update }) => {
							await update();
							await invalidateAll();
						}}
				>
					<button
						class="w-full rounded-md bg-amber-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-amber-300"
					>
						Erneut ausführen
					</button>
				</form>
				<p class="text-xs text-neutral-400">
					Mit genau diesen Beträgen; was schon erledigt ist (✓), wird nicht wiederholt. Beträge
					lassen sich nicht mehr ändern.
				</p>
			</section>
		{:else if d.dispute.status === 'resolved'}
			<section class="rounded-xl bg-surface p-6 text-sm">
				<h2 class="mb-2 text-lg font-semibold">Entscheidung</h2>
				<p class="font-medium">{d.decisionLabel}</p>
				<dl class="mt-2 space-y-1">
					<div class="flex justify-between">
						<dt>Erstattung</dt>
						<dd>{formatCents(d.dispute.refundCents ?? 0)}</dd>
					</div>
					<div class="flex justify-between">
						<dt>Auszahlung</dt>
						<dd>{formatCents(d.dispute.payoutCents ?? 0)}</dd>
					</div>
					<div class="flex justify-between text-neutral-400">
						<dt>Provision</dt>
						<dd>{formatCents(d.dispute.commissionCents ?? 0)}</dd>
					</div>
				</dl>
				<p class="mt-3 whitespace-pre-line text-neutral-300">„{d.dispute.decisionNote}“</p>
			</section>
		{:else}
			<form
				method="post"
				action="?/decide"
				use:enhance={() =>
					async ({ update }) => {
						await update({ reset: false });
						await invalidateAll();
					}}
				class="space-y-4 rounded-xl bg-surface p-6 text-sm"
			>
				<h2 class="text-lg font-semibold">Entscheiden</h2>
				<fieldset class="space-y-1.5">
					{#each disputeDecisions as option (option)}
						<label class="flex items-center gap-2">
							<input type="radio" name="decision" value={option} bind:group={decision} required />
							{disputeDecisionLabels[option]}
						</label>
					{/each}
					{#if errors.decision}<p class="text-red-400" role="alert">{errors.decision}</p>{/if}
				</fieldset>
				{#if decision === 'partial_refund'}
					<label class="block">
						<span class="font-medium">Erstattung in €</span>
						<input
							name="refund"
							inputmode="decimal"
							placeholder="z. B. 25,00"
							bind:value={refund}
							class="mt-1 w-full rounded-md border-edge"
						/>
						{#if errors.refund}<p class="mt-1 text-red-400" role="alert">{errors.refund}</p>{/if}
					</label>
				{/if}
				{#if typeof preview === 'string'}
					<p class="text-amber-300">{preview}</p>
				{:else if preview}
					<dl class="space-y-1 rounded-lg bg-raised p-3">
						<div class="flex justify-between">
							<dt>An {d.customerName}</dt>
							<dd>{formatCents(preview.refundCents)}</dd>
						</div>
						<div class="flex justify-between">
							<dt>An {d.repairerName}</dt>
							<dd>{formatCents(preview.payoutCents)}</dd>
						</div>
						<div class="flex justify-between text-neutral-400">
							<dt>Provision</dt>
							<dd>{formatCents(preview.commissionCents)}</dd>
						</div>
						{#if o.serviceFeeCents > 0}
							<div class="flex justify-between text-neutral-400">
								<dt>Servicegebühr bleibt</dt>
								<dd>{formatCents(preview.serviceFeeKeptCents)}</dd>
							</div>
						{/if}
					</dl>
				{/if}
				<label class="block">
					<span class="font-medium">Begründung (sehen beide Seiten) *</span>
					<textarea
						name="note"
						rows="3"
						required
						minlength="10"
						maxlength={DISPUTE_TEXT_MAX}
						class="mt-1 w-full rounded-md border-edge"></textarea>
					{#if errors.note}<p class="mt-1 text-red-400" role="alert">{errors.note}</p>{/if}
				</label>
				<button
					class="w-full rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
				>
					Entscheidung ausführen
				</button>
				<p class="text-xs text-neutral-400">
					Erstattung und Auszahlung laufen sofort über Stripe (Testmodus) und lassen sich hier nicht
					rückgängig machen.
				</p>
			</form>
		{/if}
	</aside>
</div>
