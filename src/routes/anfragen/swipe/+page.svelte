<script lang="ts">
	// Swipe through open requests (#62). One card at a time: right / "Merken" puts it on the
	// Merkliste, left / "Weg" hides it for me (the last one can be undone), up / tap opens it.
	// Without JavaScript the buttons are plain form posts and the page reloads with the next card.
	import { deserialize } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { tick } from 'svelte';
	import { page } from '$app/state';
	import { SvelteSet } from 'svelte/reactivity';
	import { prefersReducedMotion } from 'svelte/motion';
	import ArrowCounterClockwise from 'phosphor-svelte/lib/ArrowCounterClockwise';
	import BookmarkSimple from 'phosphor-svelte/lib/BookmarkSimple';
	import CardsThree from 'phosphor-svelte/lib/CardsThree';
	import EyeSlash from 'phosphor-svelte/lib/EyeSlash';
	import MapPin from 'phosphor-svelte/lib/MapPin';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import EmptyState from '#lib/components/EmptyState.svelte';
	import SavedRequestsPanel from '#lib/components/SavedRequestsPanel.svelte';
	import { formatDistance } from '#lib/geo.ts';
	import { handoverLabels } from '#lib/handover.ts';
	import { formatCents } from '#lib/money.ts';
	import { FLY_OFF_MS, flyOffFrame, keyAction, swipeAction, tiltDegrees } from '#lib/swipe.ts';
	import type { SwipeAction } from '#lib/swipe.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Cards swiped away here, before the server data catches up. */
	const gone = new SvelteSet<string>();
	/** The card brought back by "Rückgängig" goes on top again. */
	let restoredId = $state<string | null>(null);
	let lastHidden = $state<{ id: string; title: string } | null>(null);
	let announcement = $state('');
	let problem = $state('');

	const queue = $derived.by(() => {
		const left = data.requests.filter((r) => !gone.has(r.id));
		const i = left.findIndex((r) => r.id === restoredId);
		return i > 0 ? [left[i], ...left.slice(0, i), ...left.slice(i + 1)] : left;
	});
	const current = $derived(queue[0]);
	const savedList = $derived(data.saved.filter((s) => !gone.has(`unsaved:${s.id}`)));

	// The same search on /anfragen, to change the filters there.
	const listHref = $derived(`/anfragen${page.url.search}`);

	async function post(action: string, requestId: string) {
		const body = new FormData();
		body.set('requestId', requestId);
		const res = await fetch(`?/${action}`, {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		});
		const result = deserialize(await res.text());
		if (result.type === 'failure') {
			throw new Error((result.data?.message as string) ?? 'Das hat nicht geklappt.');
		}
		if (result.type === 'error')
			throw new Error('Das hat nicht geklappt. Bitte versuch es noch mal.');
		if (result.type === 'redirect') await goto(result.location);
	}

	async function act(action: SwipeAction) {
		const request = current;
		if (!request) return;
		if (action === 'open') return goto(`/anfragen/${request.id}`);
		problem = '';
		// The old card flies off on its way out while the next one is already there.
		flyOff = { dir: action === 'save' ? 1 : -1, fromX: releasedAt?.dx ?? 0 };
		releasedAt = null;
		gone.add(request.id);
		// Only for this swap: if no outro ran (the last card), don't keep it for a later one.
		tick().then(() => (flyOff = null));
		if (restoredId === request.id) restoredId = null;
		try {
			await post(action, request.id);
		} catch (e) {
			gone.delete(request.id);
			comeback++;
			problem = (e as Error).message;
			return;
		}
		if (action === 'save') {
			lastHidden = null;
			announcement = `„${request.title}“ gemerkt.`;
		} else {
			lastHidden = { id: request.id, title: request.title };
			announcement = `„${request.title}“ ausgeblendet.`;
		}
		await invalidateAll();
	}

	async function undo() {
		const hidden = lastHidden;
		if (!hidden) return;
		problem = '';
		try {
			await post('unhide', hidden.id);
		} catch (e) {
			problem = (e as Error).message;
			return;
		}
		lastHidden = null;
		gone.delete(hidden.id);
		comeback++;
		restoredId = hidden.id;
		announcement = `„${hidden.title}“ ist wieder da.`;
		await invalidateAll();
	}

	async function unsave(id: string) {
		gone.add(`unsaved:${id}`);
		try {
			await post('unsave', id);
		} catch (e) {
			gone.delete(`unsaved:${id}`);
			problem = (e as Error).message;
			return;
		}
		announcement = 'Von der Merkliste entfernt.';
		await invalidateAll();
		gone.delete(`unsaved:${id}`);
	}

	/** Buttons without JS post the form; with JS they go through `act`, like a swipe. */
	function onsubmit(event: SubmitEvent) {
		event.preventDefault();
		const action = (event.submitter as HTMLButtonElement | null)?.value as SwipeAction;
		if (action === 'save' || action === 'hide') act(action);
	}

	// Dragging the card.
	let drag = $state<{ x: number; y: number; dx: number; dy: number; id: number } | null>(null);

	function down(e: PointerEvent) {
		if (e.button !== 0 || (e.target as HTMLElement).closest('a')) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, id: e.pointerId };
	}
	function move(e: PointerEvent) {
		if (!drag || e.pointerId !== drag.id) return;
		drag.dx = e.clientX - drag.x;
		drag.dy = e.clientY - drag.y;
	}
	function up(e: PointerEvent) {
		if (!drag || e.pointerId !== drag.id) return;
		const action = swipeAction(drag.dx, drag.dy);
		releasedAt = { dx: drag.dx };
		drag = null;
		if (action) act(action);
	}

	const cardStyle = $derived.by(() => {
		if (!drag) return '';
		const tilt = prefersReducedMotion.current ? 0 : tiltDegrees(drag.dx);
		return `transform: translate(${drag.dx}px, ${Math.min(drag.dy, 0)}px) rotate(${tilt}deg)`;
	});
	/** Where the finger let go, so the fly-off starts there instead of the middle. */
	let releasedAt: { dx: number } | null = null;
	/** Set right before a card is swiped away; anything else (undo, errors) swaps without it. */
	let flyOff: { dir: 1 | -1; fromX: number } | null = null;
	/**
	 * Part of the card's key, counted up when a card comes back (undo, failed request). A card
	 * still flying off would otherwise be resumed by Svelte instead of a fresh one being made.
	 */
	let comeback = $state(0);

	/**
	 * Outro of a card swiped away: slides out to its side with a tilt, over the next card. The
	 * leaving copy drops its test id, heading id and pointer events and is hidden from assistive
	 * tech, so only the new card counts. No motion under `prefers-reduced-motion`: instant swap.
	 */
	function flyAway(node: HTMLElement) {
		const fly = flyOff;
		flyOff = null;
		if (!fly || prefersReducedMotion.current) return { duration: 0 };
		node.removeAttribute('data-testid');
		node.querySelector('#swipe-title')?.removeAttribute('id');
		node.removeAttribute('aria-labelledby');
		node.setAttribute('aria-hidden', 'true');
		node.inert = true;
		node.style.pointerEvents = 'none';
		node.style.zIndex = '1';
		const width = node.offsetWidth;
		return {
			duration: FLY_OFF_MS,
			css: (t: number) => {
				const { x, rotate, opacity } = flyOffFrame(1 - t, fly.dir, fly.fromX, width);
				return `transform: translate(${x}px, 0) rotate(${rotate}deg); opacity: ${opacity}`;
			}
		};
	}

	const hint = $derived(drag ? swipeAction(drag.dx, drag.dy) : null);

	function onkeydown(e: KeyboardEvent) {
		if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
		const target = e.target as HTMLElement;
		if (target.closest('input, select, textarea, dialog, [contenteditable]')) return;
		const action = keyAction(e.key);
		if (action && current) {
			e.preventDefault();
			act(action);
		} else if ((e.key === 'z' || e.key === 'Backspace') && lastHidden) {
			e.preventDefault();
			undo();
		}
	}
</script>

<svelte:head><title>Anfragen durchswipen – RepairHub</title></svelte:head>
<svelte:window {onkeydown} />

<div class="mb-4 flex flex-wrap items-center justify-between gap-3">
	<h1 class="text-3xl font-semibold tracking-tight">Durchswipen</h1>
	<SavedRequestsPanel saved={savedList} onremove={unsave} />
</div>

<p class="mb-4 text-sm text-neutral-400">
	Rechts merken, links ausblenden, nach oben für Details. Am Computer: Pfeiltasten.
	<a href={listHref} class="font-medium text-emerald-400 hover:underline">Filter ändern</a>
</p>

{#if data.filterError || data.locationError}
	<p class="mb-4 text-sm text-red-400" role="alert">{data.filterError || data.locationError}</p>
{/if}

<p class="sr-only" role="status" aria-live="polite" data-testid="swipe-status">{announcement}</p>
{#if problem || form?.message}
	<p class="mb-4 text-sm text-red-400" role="alert">{problem || form?.message}</p>
{/if}

{#if current}
	<!-- Clips a card flying off to the side, so the page doesn't scroll sideways meanwhile. -->
	<div class="overflow-x-clip">
		<div class="mx-auto max-w-md">
			<p class="mb-2 text-xs text-neutral-500 tabular-nums">
				Noch {queue.length}
				{queue.length === 1 ? 'Anfrage' : 'Anfragen'}
			</p>
			<div class="grid">
				{#key `${current.id}:${comeback}`}
					<article
						out:flyAway
						class="relative col-start-1 row-start-1 touch-none overflow-hidden rounded-2xl bg-surface shadow-xl ring-1 shadow-black/40 ring-edge select-none {drag
							? 'cursor-grabbing'
							: 'cursor-grab motion-safe:transition-transform'}"
						style={cardStyle}
						onpointerdown={down}
						onpointermove={move}
						onpointerup={up}
						onpointercancel={() => (drag = null)}
						aria-labelledby="swipe-title"
						data-testid="swipe-card"
					>
						{#if current.coverUrl}
							<img
								src={current.coverUrl}
								alt="Foto zu „{current.title}“"
								draggable="false"
								width="448"
								height="256"
								class="h-64 w-full bg-raised object-cover"
							/>
						{:else}
							<div
								class="flex h-64 items-center justify-center bg-raised text-neutral-600"
								aria-hidden="true"
							>
								<Wrench size={56} weight="duotone" />
							</div>
						{/if}
						{#if hint === 'save' || hint === 'hide'}
							<span
								class="absolute top-4 rounded-md px-3 py-1 text-sm font-bold {hint === 'save'
									? 'left-4 bg-emerald-400 text-neutral-950'
									: 'right-4 bg-red-400 text-neutral-950'}"
								aria-hidden="true">{hint === 'save' ? 'Merken' : 'Weg'}</span
							>
						{/if}
						<div class="p-5">
							<div class="mb-1 text-xs font-medium text-emerald-400">{current.categoryName}</div>
							<h2 id="swipe-title" class="text-xl font-semibold">
								<a href="/anfragen/{current.id}" class="hover:underline">{current.title}</a>
							</h2>
							<dl class="mt-3 space-y-1 text-sm text-neutral-300">
								<div class="flex items-center gap-1">
									<dt class="sr-only">Ort</dt>
									<MapPin size={14} weight="bold" class="text-neutral-500" />
									<dd>
										{current.plz}
										{current.city}
										{#if current.distanceKm != null}
											<span class="text-neutral-500">· {formatDistance(current.distanceKm)}</span>
										{/if}
									</dd>
								</div>
								<div class="flex gap-1">
									<dt class="text-neutral-500">Budget:</dt>
									<dd class="tabular-nums">
										{current.budgetCents ? `bis ca. ${formatCents(current.budgetCents)}` : 'offen'}
									</dd>
								</div>
								<div class="flex gap-1">
									<dt class="text-neutral-500">Übergabe:</dt>
									<dd>{current.handoverModes.map((m) => handoverLabels[m]).join(' · ')}</dd>
								</div>
							</dl>
						</div>
					</article>
				{/key}
			</div>

			<form method="post" class="mt-4 grid grid-cols-2 gap-3" {onsubmit}>
				<input type="hidden" name="requestId" value={current.id} />
				<button
					name="action"
					value="hide"
					formaction="?/hide"
					class="inline-flex items-center justify-center gap-2 rounded-md bg-raised py-3 font-semibold hover:bg-edge"
					aria-label="Weg: „{current.title}“ ausblenden"
				>
					<EyeSlash size={18} weight="bold" class="text-red-300" />
					Weg
				</button>
				<button
					name="action"
					value="save"
					formaction="?/save"
					class="inline-flex items-center justify-center gap-2 rounded-md bg-emerald-400 py-3 font-semibold text-neutral-950 hover:bg-emerald-300"
					aria-label="Merken: „{current.title}“ auf die Merkliste"
				>
					<BookmarkSimple size={18} weight="bold" />
					Merken
				</button>
			</form>
			<a
				href="/anfragen/{current.id}"
				class="mt-3 block tap text-center text-sm font-medium text-neutral-300 hover:text-neutral-100"
			>
				Details ansehen
			</a>
		</div>
	</div>
{:else}
	<EmptyState
		icon={CardsThree}
		title="Alles durchgeswipt"
		text="Gerade gibt es keine weiteren passenden Anfragen. Schau später wieder vorbei oder ändere die Filter."
		action={savedList.length
			? { href: '/anfragen/merkliste', label: 'Zur Merkliste' }
			: { href: listHref, label: 'Filter ändern' }}
	/>
{/if}

{#if lastHidden}
	<div
		class="mx-auto mt-4 flex max-w-md items-center justify-between gap-3 rounded-lg bg-raised p-3 text-sm"
	>
		<span>„{lastHidden.title}“ ausgeblendet.</span>
		<button
			type="button"
			onclick={undo}
			class="inline-flex items-center gap-1 font-semibold text-emerald-400 hover:underline"
		>
			<ArrowCounterClockwise size={14} weight="bold" />
			Rückgängig
		</button>
	</div>
{:else if form && 'hidden' in form && form.hidden}
	<!-- Without JavaScript: undo by posting the form. -->
	<form method="post" action="?/unhide" class="mx-auto mt-4 max-w-md text-sm">
		<input type="hidden" name="requestId" value={form.hidden} />
		<button class="font-semibold text-emerald-400 hover:underline">Ausblenden rückgängig</button>
	</form>
{/if}
