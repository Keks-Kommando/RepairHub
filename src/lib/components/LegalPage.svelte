<script lang="ts">
	// Frame for the legal pages (#56): title, date, the draft note and readable running text.
	import type { Snippet } from 'svelte';
	import Info from 'phosphor-svelte/lib/Info';

	let { title, updated, children }: { title: string; updated: string; children: Snippet } =
		$props();
</script>

<svelte:head><title>{title} – RepairHub</title></svelte:head>

<article class="legal max-w-2xl">
	<h1 class="text-3xl font-semibold tracking-tight">{title}</h1>
	<p class="mt-2 text-sm text-neutral-500">Stand: {updated}</p>

	<aside
		class="mt-6 flex gap-3 rounded-xl bg-amber-400/10 p-4 text-sm text-amber-100 ring-1 ring-amber-400/30"
		aria-label="Hinweis"
	>
		<Info size={20} weight="duotone" class="shrink-0 text-amber-300" />
		<p>
			RepairHub ist ein Schulprojekt. Dieser Text ist ein Entwurf des Teams, keine Rechtsberatung
			und vor einem echten Start noch rechtlich zu prüfen. Angaben in eckigen Klammern [ … ] sind
			Platzhalter.
		</p>
	</aside>

	<div class="mt-8">
		{@render children()}
	</div>
</article>

<style>
	.legal :global(h2) {
		margin-top: 2.5rem;
		font-size: 1.25rem;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.legal :global(h3) {
		margin-top: 1.5rem;
		font-weight: 600;
	}
	.legal :global(:where(h2, h3) + *) {
		margin-top: 0.75rem;
	}
	.legal :global(p),
	.legal :global(ul),
	.legal :global(ol),
	.legal :global(dl) {
		color: var(--color-neutral-300);
		line-height: 1.7;
	}
	.legal :global(* + p),
	.legal :global(* + ul),
	.legal :global(* + ol),
	.legal :global(* + dl) {
		margin-top: 0.75rem;
	}
	.legal :global(ul) {
		list-style: disc;
		padding-left: 1.25rem;
	}
	.legal :global(ol) {
		list-style: decimal;
		padding-left: 1.25rem;
	}
	.legal :global(li + li) {
		margin-top: 0.375rem;
	}
	.legal :global(strong) {
		color: var(--color-neutral-100);
		font-weight: 600;
	}
	.legal :global(.mark) {
		border-radius: 0.25rem;
		background: color-mix(in oklab, var(--color-amber-400) 15%, transparent);
		padding: 0 0.25rem;
		color: var(--color-amber-200);
	}
	/* Links in running text are underlined, so they don't rely on colour alone (WCAG 1.4.1). */
	.legal :global(a) {
		color: var(--color-emerald-400);
		text-decoration: underline;
		text-underline-offset: 2px;
	}
</style>
