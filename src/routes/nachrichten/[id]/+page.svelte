<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { tick } from 'svelte';
	import { contactInfoWarning, looksLikeContactInfo } from '#lib/contact.ts';
	import Avatar from '#lib/components/Avatar.svelte';
	import { MAX_CHAT_IMAGES } from '#lib/chat-images.ts';
	import { PHOTO_MAX_ORIGINAL_BYTES, shrinkPhoto } from '#lib/images.ts';
	import { photoSizeValue, sizeAttrs, type PhotoSize } from '#lib/photo-sizes.ts';
	import CaretLeft from 'phosphor-svelte/lib/CaretLeft';
	import CaretRight from 'phosphor-svelte/lib/CaretRight';
	import ImageSquare from 'phosphor-svelte/lib/ImageSquare';
	import X from 'phosphor-svelte/lib/X';
	import type { PageProps } from './$types';

	const POLL_INTERVAL_MS = 5000;

	let { data, form }: PageProps = $props();
	const conversation = $derived(data.conversation);

	type Message = (typeof data.messages)[number];

	// Messages fetched by polling since the last page load. Kept apart from `data.messages`,
	// because other reloads (e.g. the header badge) hand us a new `data` and must not drop them.
	let polled = $state<Message[]>([]);
	const messages = $derived.by(() => {
		const known = new Set(data.messages.map((m) => m.id));
		return [...data.messages, ...polled.filter((m) => !known.has(m.id))];
	});

	let body = $state('');
	let sending = $state(false);
	let list = $state<HTMLElement>();
	let formElement = $state<HTMLFormElement>();

	const showContactWarning = $derived(!conversation.bookedOrderId && looksLikeContactInfo(body));

	// Images for the next message (#40): shrunk in the browser, uploaded to the private chat
	// bucket right away, sent as paths with the message.
	let attachments = $state<{ path: string; preview: string; size: PhotoSize }[]>([]);
	let uploading = $state(0);
	let imageProblem = $state('');
	let fileInput = $state<HTMLInputElement>();
	const canSend = $derived(
		!sending && !uploading && (body.trim() !== '' || attachments.length > 0)
	);

	async function attach() {
		const files = [...(fileInput?.files ?? [])];
		if (fileInput) fileInput.value = '';
		imageProblem = '';
		const free = MAX_CHAT_IMAGES - attachments.length;
		if (files.length > free) {
			imageProblem = `Höchstens ${MAX_CHAT_IMAGES} Bilder pro Nachricht.`;
		}
		const chosen = files.slice(0, free);
		if (!chosen.length) return;

		uploading = chosen.length;
		try {
			const shrunk: { photo: Blob; size: PhotoSize }[] = [];
			for (const file of chosen) {
				if (file.size > PHOTO_MAX_ORIGINAL_BYTES) {
					imageProblem = `„${file.name}“ ist größer als 10 MB.`;
					continue;
				}
				try {
					shrunk.push(await shrinkPhoto(file, { thumb: false }));
				} catch {
					imageProblem = `„${file.name}“ kann dein Browser nicht lesen. Bitte als JPEG oder PNG.`;
				}
			}
			if (!shrunk.length) return;
			const res = await fetch('/api/uploads/chat-images', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					conversationId: conversation.id,
					types: shrunk.map((s) => s.photo.type)
				})
			});
			if (!res.ok) {
				imageProblem =
					(await res.json().catch(() => null))?.message ?? 'Bilder gerade nicht möglich.';
				return;
			}
			const { uploads } = (await res.json()) as { uploads: { path: string; uploadUrl: string }[] };
			const done = await Promise.all(
				uploads.map(async ({ path, uploadUrl }, i) => {
					const { photo, size } = shrunk[i];
					const put = await fetch(uploadUrl, {
						method: 'PUT',
						headers: { 'Content-Type': photo.type },
						body: photo
					}).catch(() => null);
					return put?.ok ? { path, preview: URL.createObjectURL(photo), size } : null;
				})
			);
			const ok = done.filter((d) => d !== null);
			if (ok.length < done.length) imageProblem = 'Ein Bild konnte nicht hochgeladen werden.';
			attachments = [...attachments, ...ok];
		} finally {
			uploading = 0;
		}
	}

	async function detach(index: number) {
		URL.revokeObjectURL(attachments[index].preview);
		attachments = attachments.filter((_, i) => i !== index);
		// The focused remove button is gone; keyboard users continue at "Bilder anhängen".
		await tick();
		fileInput?.focus();
	}

	// Lightbox: the images of one message, one shown big.
	let lightbox = $state<{ ids: string[]; index: number } | null>(null);
	let dialog = $state<HTMLDialogElement>();
	function openLightbox(ids: string[], index: number) {
		lightbox = { ids, index };
		tick().then(() => dialog?.showModal());
	}
	function step(by: number) {
		if (!lightbox) return;
		const n = lightbox.ids.length;
		lightbox = { ...lightbox, index: (lightbox.index + by + n) % n };
	}
	function onLightboxKey(event: KeyboardEvent) {
		if (event.key === 'ArrowRight') step(1);
		if (event.key === 'ArrowLeft') step(-1);
	}

	let polling = false;
	async function poll() {
		if (polling || document.visibilityState !== 'visible') return;
		polling = true;
		try {
			const last = messages.at(-1);
			const query = last ? `?after=${encodeURIComponent(last.createdAt.toISOString())}` : '';
			const response = await fetch(`/api/conversations/${conversation.id}/messages${query}`, {
				cache: 'no-store'
			});
			if (!response.ok) return;

			const { messages: incoming } = (await response.json()) as {
				messages: (Omit<Message, 'createdAt'> & { createdAt: string })[];
			};
			const known = new Set(messages.map((m) => m.id));
			const fresh = incoming
				.filter((m) => !known.has(m.id))
				.map((m) => ({ ...m, createdAt: new Date(m.createdAt) }));
			if (fresh.length) polled = [...polled, ...fresh];
		} catch {
			// Offline or server hiccup: try again on the next tick.
		} finally {
			polling = false;
		}
	}

	$effect(() => {
		void conversation.id;
		polled = [];
		// Opening a chat marks it as read on the server; refresh the header badge.
		invalidate('app:unread');

		const timer = setInterval(poll, POLL_INTERVAL_MS);
		// Hidden tabs don't poll, so catch up right away when the chat is looked at again.
		const catchUp = () => poll();
		document.addEventListener('visibilitychange', catchUp);
		window.addEventListener('focus', catchUp);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', catchUp);
			window.removeEventListener('focus', catchUp);
		};
	});

	// Keep the newest message in view.
	$effect(() => {
		void messages.length;
		tick().then(() => list?.scrollTo({ top: list.scrollHeight }));
	});

	function onKeydown(event: KeyboardEvent) {
		// On touch keyboards there is no Shift+Enter, so Enter makes a new line; "Senden" sends.
		if (matchMedia('(pointer: coarse)').matches) return;
		if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
			event.preventDefault();
			if (canSend) formElement?.requestSubmit();
		}
	}

	const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
	const time = (d: Date) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
	import ReportButton from '#lib/components/ReportButton.svelte';
</script>

<svelte:head><title>Chat mit {conversation.otherPartyName} – RepairHub</title></svelte:head>

<a href="/nachrichten" class="inline-flex tap text-sm text-emerald-400 hover:underline"
	>← Alle Nachrichten</a
>

<div class="mt-4 flex h-[70dvh] min-h-80 flex-col rounded-xl bg-surface">
	<header class="flex items-center gap-3 border-b border-edge p-4">
		<Avatar name={conversation.otherPartyName} image={conversation.otherPartyImage} />
		<div class="min-w-0">
			<h1 class="font-semibold">
				<a href="/nutzer/{conversation.otherPartyId}" class="hover:underline">
					{conversation.otherPartyName}
				</a>
			</h1>
			<div class="text-sm text-neutral-400">
				<a href="/anfragen/{conversation.requestId}" class="hover:underline">
					{conversation.requestTitle}
				</a>
				{#if conversation.bookedOrderId}
					·
					<a
						href="/auftraege/{conversation.bookedOrderId}"
						class="text-emerald-400 hover:underline"
					>
						Zum Auftrag
					</a>
				{/if}
			</div>
		</div>
	</header>

	<!-- A log: new messages from polling are read out; focusable so the keyboard can scroll it. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		bind:this={list}
		role="log"
		aria-label="Verlauf"
		tabindex="0"
		class="flex-1 space-y-2 overflow-y-auto p-4"
	>
		{#each messages as m, i (m.id)}
			{@const mine = m.senderId === data.userId}
			{#if i === 0 || !sameDay(messages[i - 1].createdAt, m.createdAt)}
				<div class="py-2 text-center text-xs text-neutral-500">
					{m.createdAt.toLocaleDateString('de-DE', {
						weekday: 'short',
						day: 'numeric',
						month: 'long'
					})}
				</div>
			{/if}
			<div class="flex {mine ? 'justify-end' : 'justify-start'}">
				<div
					class="max-w-[80%] rounded-lg px-3 py-2 {mine
						? 'bg-emerald-400 text-neutral-950'
						: 'bg-raised text-neutral-100'}"
				>
					{#if m.images.length}
						<div class="mb-1 grid gap-1 {m.images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}">
							{#each m.images as image, index (image.id)}
								<button
									type="button"
									onclick={() =>
										openLightbox(
											m.images.map((i) => i.id),
											index
										)}
									class="block overflow-hidden rounded-md bg-black/20"
									aria-label="Bild {index + 1} von {m.images.length} groß anzeigen"
								>
									<!-- The stored size reserves the space before the image loads. -->
									<img
										src="/api/chat-images/{image.id}"
										alt="Bild {index + 1}"
										loading="lazy"
										decoding="async"
										{...sizeAttrs(image)}
										class="size-full max-h-64 object-cover {m.images.length === 1
											? 'max-w-64'
											: 'aspect-square w-32'}"
									/>
								</button>
							{/each}
						</div>
					{/if}
					{#if m.body}
						<p class="text-sm break-words whitespace-pre-line">{m.body}</p>
					{/if}
					<div
						class="mt-0.5 text-right text-xs {mine ? 'text-neutral-950/60' : 'text-neutral-500'}"
					>
						{#if !mine}
							<ReportButton targetType="message" targetId={m.id} class="mr-2" />
						{/if}
						{time(m.createdAt)}
					</div>
				</div>
			</div>
		{:else}
			<p class="py-8 text-center text-sm text-neutral-500">
				Noch keine Nachrichten. Schreib die erste.
			</p>
		{/each}
	</div>

	<form
		bind:this={formElement}
		method="post"
		use:enhance={() => {
			sending = true;
			return async ({ result, update }) => {
				sending = false;
				if (result.type === 'success') {
					body = '';
					for (const a of attachments) URL.revokeObjectURL(a.preview);
					attachments = [];
				}
				await update({ reset: false });
			};
		}}
		class="border-t border-edge p-3"
	>
		{#if showContactWarning}
			<p class="mb-2 rounded-md bg-amber-400/10 p-2 text-xs text-amber-300">{contactInfoWarning}</p>
		{/if}
		{#if form?.message}
			<p class="mb-2 text-sm text-red-400" role="alert">{form.message}</p>
		{/if}
		{#if imageProblem}
			<p class="mb-2 text-sm text-red-400" role="alert">{imageProblem}</p>
		{/if}
		{#each attachments as a (a.path)}
			<input type="hidden" name="images" value={a.path} />
			<input type="hidden" name="imageSizes" value={photoSizeValue(a.path, a.size)} />
		{/each}
		{#if attachments.length || uploading}
			<ul class="mb-2 flex flex-wrap gap-2">
				{#each attachments as a, i (a.path)}
					<li class="relative size-16 overflow-hidden rounded-md bg-raised">
						<img src={a.preview} alt="Anhang {i + 1}" class="size-full object-cover" />
						<button
							type="button"
							onclick={() => detach(i)}
							class="absolute top-0.5 right-0.5 rounded bg-canvas/90 p-0.5 text-red-400 hover:bg-edge"
							aria-label="Anhang {i + 1} entfernen"
						>
							<X size={12} weight="bold" />
						</button>
					</li>
				{/each}
				{#if uploading}
					<li
						class="flex size-16 items-center justify-center rounded-md bg-raised text-xs text-neutral-400"
					>
						Lädt …
					</li>
				{/if}
			</ul>
		{/if}
		<div class="flex items-end gap-2">
			<label
				class="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-neutral-300 hover:bg-raised hover:text-neutral-100 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-emerald-400 pointer-coarse:size-11 {attachments.length >=
					MAX_CHAT_IMAGES || uploading
					? 'pointer-events-none opacity-40'
					: ''}"
				title="Bilder anhängen (bis zu {MAX_CHAT_IMAGES})"
			>
				<ImageSquare size={22} weight="bold" />
				<span class="sr-only">Bilder anhängen</span>
				<input
					bind:this={fileInput}
					type="file"
					accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
					multiple
					disabled={attachments.length >= MAX_CHAT_IMAGES || uploading > 0}
					onchange={attach}
					class="sr-only"
				/>
			</label>
			<textarea
				name="body"
				rows="2"
				maxlength={data.maxLength}
				placeholder="Nachricht schreiben …"
				aria-label="Nachricht"
				aria-describedby="composer-hint"
				bind:value={body}
				onkeydown={onKeydown}
				class="min-w-0 flex-1 resize-none rounded-md border-edge text-sm"></textarea>
			<button
				disabled={!canSend}
				class="rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-300 disabled:opacity-50"
			>
				Senden
			</button>
		</div>
		<p id="composer-hint" class="mt-1 hidden text-xs text-neutral-500 pointer-fine:block">
			Enter sendet, Shift+Enter macht eine neue Zeile.
		</p>
	</form>
</div>

{#if lightbox}
	<!-- Lightbox (#40): click outside or Esc closes, arrows step through the message's images. -->
	<dialog
		bind:this={dialog}
		onclose={() => {
			// The close event comes a moment later; reopened by then (fast Esc + Enter), keep it.
			if (!dialog?.open) lightbox = null;
		}}
		onkeydown={onLightboxKey}
		onclick={(e) => e.target === dialog && dialog?.close()}
		class="m-auto max-h-[92dvh] max-w-[92vw] bg-transparent p-0 backdrop:bg-black/85"
		aria-label="Bild {lightbox.index + 1} von {lightbox.ids.length}"
	>
		<img
			src="/api/chat-images/{lightbox.ids[lightbox.index]}"
			alt="Bild {lightbox.index + 1} von {lightbox.ids.length}"
			class="max-h-[85dvh] max-w-[92vw] rounded-lg object-contain"
		/>
		<div class="mt-2 flex items-center justify-center gap-3 text-sm text-neutral-200">
			{#if lightbox.ids.length > 1}
				<button
					type="button"
					onclick={() => step(-1)}
					class="rounded-md bg-surface p-2 hover:bg-raised"
					aria-label="Vorheriges Bild"
				>
					<CaretLeft size={18} weight="bold" />
				</button>
				<span class="tabular-nums">{lightbox.index + 1} / {lightbox.ids.length}</span>
				<button
					type="button"
					onclick={() => step(1)}
					class="rounded-md bg-surface p-2 hover:bg-raised"
					aria-label="Nächstes Bild"
				>
					<CaretRight size={18} weight="bold" />
				</button>
			{/if}
			<button
				type="button"
				onclick={() => dialog?.close()}
				class="rounded-md bg-surface px-3 py-2 font-semibold hover:bg-raised"
			>
				Schließen
			</button>
		</div>
	</dialog>
{/if}
