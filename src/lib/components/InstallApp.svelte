<script lang="ts" module>
	/** Chromium's install prompt event (not in the DOM typings). */
	interface BeforeInstallPromptEvent extends Event {
		prompt(): Promise<void>;
		userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
	}

	declare global {
		interface Window {
			/** Stashed by the inline script in app.html (#60). */
			__installPrompt?: BeforeInstallPromptEvent;
		}
	}
</script>

<script lang="ts">
	import DeviceMobile from 'phosphor-svelte/lib/DeviceMobile';

	// #60: only shown where the browser offers installation (Chrome/Edge on Android and desktop)
	// and the app is not installed yet. Safari has no such event; there it's "Zum Home-Bildschirm".
	let installPrompt = $state<BeforeInstallPromptEvent>();

	$effect(() => {
		const sync = () => (installPrompt = window.__installPrompt);
		sync();
		addEventListener('installpromptready', sync);
		addEventListener('appinstalled', sync);
		return () => {
			removeEventListener('installpromptready', sync);
			removeEventListener('appinstalled', sync);
		};
	});

	async function install() {
		const event = installPrompt;
		if (!event) return;
		// A prompt can only be shown once; the browser fires a fresh event if it may ask again.
		window.__installPrompt = installPrompt = undefined;
		await event.prompt();
	}
</script>

{#if installPrompt}
	<section class="space-y-4 rounded-xl bg-surface p-6">
		<div>
			<h2 class="font-semibold">App installieren</h2>
			<p class="text-sm text-neutral-300">
				Leg RepairHub auf deinen Startbildschirm und öffne es wie eine App, ohne Browserleiste.
			</p>
		</div>
		<button
			type="button"
			onclick={install}
			class="inline-flex items-center gap-2 rounded-md bg-neutral-800 px-3 py-2 font-semibold hover:bg-neutral-700"
		>
			<DeviceMobile size={18} /> App installieren
		</button>
	</section>
{/if}
