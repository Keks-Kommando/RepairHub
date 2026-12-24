<script lang="ts">
	// The Merkliste (#63) as a panel: a drawer from the right on desktop, a bottom sheet on
	// phones. A native <dialog>, so focus stays inside and Escape closes it. Removing calls
	// `onremove`; sending quotes happens on /anfragen/merkliste.
	import BookmarkSimple from 'phosphor-svelte/lib/BookmarkSimple';
	import X from 'phosphor-svelte/lib/X';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import { formatCents } from '#lib/money.ts';

	type Saved = {
		id: string;
		title: string;
		categoryName: string;
		budgetCents: number | null;
		coverUrl: string | null;
		quotable: boolean;
	};

	let { saved, onremove }: { saved: Saved[]; onremove: (id: string) => void } = $props();

	let dialog = $state<HTMLDialogElement>();
	const quotable = $derived(saved.filter((s) => s.quotable).length);
</script>

<button
	type="button"
	onclick={() => dialog?.showModal()}
	class="inline-flex items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm font-semibold hover:bg-edge"
	aria-haspopup="dialog"
>
	<BookmarkSimple size={16} weight="duotone" class="text-emerald-400" />
	Merkliste
	<span class="rounded-full bg-edge px-2 text-xs tabular-nums" data-testid="saved-count"
		>{saved.length}</span
	>
</button>

<dialog
	bind:this={dialog}
	onclick={(e) => e.target === dialog && dialog?.close()}
	aria-labelledby="merkliste-title"
	class="mx-0 mt-auto mb-0 max-h-[85vh] w-full max-w-none rounded-t-2xl bg-surface p-0 text-neutral-100 ring-1 ring-edge backdrop:bg-black/70 sm:my-0 sm:mr-0 sm:ml-auto sm:h-full sm:max-h-none sm:w-96 sm:rounded-none sm:rounded-l-2xl"
>
	<div class="flex h-full flex-col">
		<div class="flex items-center justify-between border-b border-edge p-4">
			<h2 id="merkliste-title" class="text-lg font-semibold">Merkliste ({saved.length})</h2>
			<button
				type="button"
				onclick={() => dialog?.close()}
				class="tap rounded-md p-2 hover:bg-raised"
				aria-label="Merkliste schließen"
			>
				<X size={18} weight="bold" />
			</button>
		</div>
		{#if saved.length}
			<ul class="flex-1 space-y-2 overflow-y-auto p-4">
				{#each saved as s (s.id)}
					<li class="flex items-center gap-3 rounded-lg bg-raised p-2">
						{#if s.coverUrl}
							<img
								src={s.coverUrl}
								alt=""
								width="48"
								height="48"
								class="size-12 shrink-0 rounded-md object-cover"
							/>
						{:else}
							<div
								class="flex size-12 shrink-0 items-center justify-center rounded-md bg-edge text-neutral-500"
								aria-hidden="true"
							>
								<Wrench size={20} weight="duotone" />
							</div>
						{/if}
						<div class="min-w-0 flex-1">
							<a href="/anfragen/{s.id}" class="block truncate font-medium hover:underline"
								>{s.title}</a
							>
							<p class="text-xs text-neutral-400">
								{s.categoryName}{#if s.budgetCents}
									· bis ca. {formatCents(s.budgetCents)}{/if}
								{#if !s.quotable}<span class="text-amber-300">
										· nimmt keine Angebote mehr an</span
									>{/if}
							</p>
						</div>
						<button
							type="button"
							onclick={() => onremove(s.id)}
							class="tap rounded-md p-2 text-neutral-400 hover:bg-edge hover:text-neutral-100"
							aria-label="„{s.title}“ von der Merkliste entfernen"
						>
							<X size={16} weight="bold" />
						</button>
					</li>
				{/each}
			</ul>
			<div class="border-t border-edge p-4">
				<a
					href="/anfragen/merkliste"
					class="block rounded-md bg-emerald-400 py-2 text-center font-semibold text-neutral-950 hover:bg-emerald-300"
				>
					{quotable === 1 ? '1 Angebot' : `${quotable} Angebote`} senden
				</a>
			</div>
		{:else}
			<p class="p-4 text-sm text-neutral-400">
				Noch nichts gemerkt. Wisch eine Anfrage nach rechts oder tippe auf „Merken“.
			</p>
		{/if}
	</div>
</dialog>
