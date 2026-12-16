<script lang="ts">
	// Reviews a user received, for /nutzer/[id] and /reparateure/[id]. Admins get a remove button,
	// which posts to the page's `?/removeReview` action.
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import ConfirmButton from '#lib/components/ConfirmButton.svelte';
	import Stars from '#lib/components/Stars.svelte';

	let {
		reviews,
		isAdmin = false,
		emptyText = 'Noch keine Bewertungen.'
	}: {
		reviews: {
			id: string;
			authorId: string;
			authorName: string;
			authorImage: string | null;
			direction: 'customer_to_repairer' | 'repairer_to_customer';
			requestTitle: string;
			rating: number;
			text: string | null;
			createdAt: Date;
		}[];
		isAdmin?: boolean;
		emptyText?: string;
	} = $props();
	import ReportButton from '#lib/components/ReportButton.svelte';
	import { page } from '$app/state';
</script>

{#if reviews.length}
	<ul class="space-y-3">
		{#each reviews as r (r.id)}
			<li class="rounded-xl bg-surface p-4">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="flex items-center gap-2">
						<Avatar name={r.authorName} image={r.authorImage} size="sm" />
						<div>
							<a href="/nutzer/{r.authorId}" class="text-sm font-medium hover:underline">
								{r.authorName}
							</a>
							<div class="text-xs text-neutral-400">
								{r.direction === 'customer_to_repairer'
									? 'als Auftraggeber über die Reparatur'
									: 'als Reparateur über den Auftrag'}
								„{r.requestTitle}“ · {r.createdAt.toLocaleDateString('de-DE')}
							</div>
						</div>
					</div>
					<Stars rating={r.rating} />
				</div>
				{#if r.text}
					<p class="mt-2 text-sm whitespace-pre-line text-neutral-200">{r.text}</p>
				{/if}
				{#if page.data.user?.id !== r.authorId}
					<div class="mt-2"><ReportButton targetType="review" targetId={r.id} /></div>
				{/if}
				{#if isAdmin}
					<form method="post" action="?/removeReview" use:enhance class="mt-2">
						<input type="hidden" name="reviewId" value={r.id} />
						<ConfirmButton
							label="Bewertung entfernen (Admin)"
							message="Diese Bewertung endgültig entfernen?"
							confirmLabel="Entfernen"
							class="text-xs text-neutral-400 hover:text-red-400"
						/>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-neutral-400">{emptyText}</p>
{/if}
