<script lang="ts">
	// "Melden" (#52): a small link that opens a dialog with reason and text, posts to /api/reports
	// and answers in place. Logged-out users are sent to the login first.
	import { page } from '$app/state';
	import Flag from 'phosphor-svelte/lib/Flag';
	import {
		REPORT_DETAILS_MAX,
		reportReasonLabels,
		reportReasons,
		reportTargetLabels,
		type ReportTarget
	} from '#lib/reports.ts';

	let {
		targetType,
		targetId,
		label = 'Melden',
		class: className = ''
	}: { targetType: ReportTarget; targetId: string; label?: string; class?: string } = $props();

	let dialog = $state<HTMLDialogElement>();
	let busy = $state(false);
	let problem = $state('');
	let done = $state(false);

	const loggedIn = $derived(Boolean(page.data.user));
	const loginHref = $derived(
		`/anmelden?redirectTo=${encodeURIComponent(page.url.pathname + page.url.search)}`
	);

	function open() {
		problem = '';
		done = false;
		dialog?.showModal();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = new FormData(event.currentTarget as HTMLFormElement);
		busy = true;
		problem = '';
		const res = await fetch('/api/reports', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				targetType,
				targetId,
				reason: form.get('reason'),
				details: form.get('details') ?? ''
			})
		}).catch(() => null);
		busy = false;
		if (res?.ok) {
			done = true;
			return;
		}
		problem = (await res?.json().catch(() => null))?.message ?? 'Melden gerade nicht möglich.';
	}
</script>

{#if loggedIn}
	<button
		type="button"
		onclick={open}
		class="inline-flex items-center gap-1 text-xs text-neutral-500 transition-colors hover:text-red-300 {className}"
	>
		<Flag size={12} weight="bold" />
		{label}
	</button>
{:else}
	<a
		href={loginHref}
		class="inline-flex items-center gap-1 text-xs text-neutral-500 transition-colors hover:text-red-300 {className}"
	>
		<Flag size={12} weight="bold" />
		{label}
	</a>
{/if}

<dialog
	bind:this={dialog}
	onclick={(e) => e.target === dialog && dialog?.close()}
	class="m-auto w-[min(28rem,92vw)] rounded-xl bg-surface p-0 text-neutral-100 ring-1 ring-edge backdrop:bg-black/70"
	aria-label="{reportTargetLabels[targetType]} melden"
>
	<div class="p-6">
		<h2 class="flex items-center gap-2 text-lg font-semibold">
			<Flag size={18} weight="duotone" class="text-red-300" />
			{reportTargetLabels[targetType]} melden
		</h2>
		{#if done}
			<p class="mt-4 text-sm text-neutral-300">
				Danke! Unser Team sieht sich das an. Du bekommst eine Benachrichtigung, sobald es bearbeitet
				ist.
			</p>
			<div class="mt-6 flex justify-end">
				<button
					type="button"
					onclick={() => dialog?.close()}
					class="rounded-md bg-raised px-3 py-2 text-sm font-semibold hover:bg-edge"
				>
					Schließen
				</button>
			</div>
		{:else}
			<form onsubmit={submit} class="mt-4 space-y-4">
				<fieldset>
					<legend class="text-sm font-medium">Grund *</legend>
					<div class="mt-2 space-y-1.5">
						{#each reportReasons as reason (reason)}
							<label class="flex items-center gap-2 text-sm">
								<input type="radio" name="reason" value={reason} required class="border-edge" />
								{reportReasonLabels[reason]}
							</label>
						{/each}
					</div>
				</fieldset>
				<label class="block">
					<span class="text-sm font-medium">Was ist passiert?</span>
					<textarea
						name="details"
						rows="3"
						maxlength={REPORT_DETAILS_MAX}
						placeholder="Optional, bei „Sonstiges“ bitte kurz beschreiben"
						class="mt-1 w-full rounded-md border-edge text-sm"></textarea>
				</label>
				{#if problem}
					<p class="text-sm text-red-400" role="alert">{problem}</p>
				{/if}
				<div class="flex justify-end gap-2">
					<button
						type="button"
						onclick={() => dialog?.close()}
						class="rounded-md px-3 py-2 text-sm font-semibold text-neutral-300 hover:bg-raised"
					>
						Abbrechen
					</button>
					<button
						disabled={busy}
						class="rounded-md bg-red-400 px-3 py-2 text-sm font-semibold text-neutral-950 hover:bg-red-300 disabled:opacity-60"
					>
						{busy ? 'Wird gesendet …' : 'Melden'}
					</button>
				</div>
			</form>
		{/if}
	</div>
</dialog>
