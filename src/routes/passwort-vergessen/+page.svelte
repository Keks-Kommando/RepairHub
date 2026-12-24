<script lang="ts">
	import { enhance } from '$app/forms';
	import { fieldAria } from '#lib/field-aria.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Passwort vergessen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-sm">
	<h1 class="mb-6 text-3xl font-semibold tracking-tight">Passwort vergessen</h1>
	{#if !data.mailConfigured}
		<div class="space-y-3 rounded-xl bg-surface p-6 text-sm text-neutral-300">
			<p>
				Zurücksetzen per E-Mail geht im Moment noch nicht, weil der E-Mail-Versand nicht
				eingerichtet ist.
			</p>
			<p>
				Bitte wende dich an den Admin: er kann dir ein temporäres Passwort geben, das du nach der
				Anmeldung durch ein eigenes ersetzt.
			</p>
		</div>
	{:else if form && 'sent' in form}
		<p class="rounded-xl bg-surface p-6 text-sm text-neutral-300">{form.sent}</p>
	{:else}
		<form method="post" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
			<p class="text-sm text-neutral-300">
				Gib die E-Mail deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues Passwort
				wählst.
			</p>
			<label class="block">
				<span class="text-sm font-medium">E-Mail</span>
				<input
					type="email"
					name="email"
					required
					autocomplete="email"
					{...fieldAria(
						form && 'invalid' in form && form.invalid ? form.message : '',
						'reset-error'
					)}
					value={form?.email ?? ''}
					class="mt-1 w-full rounded-md border-edge"
				/>
			</label>
			{#if form && 'message' in form}
				<p id="reset-error" class="text-sm text-red-400" role="alert">{form.message}</p>
			{/if}
			<button
				class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Link schicken
			</button>
		</form>
	{/if}
	<p class="mt-4 text-center text-sm text-neutral-300">
		<a href="/anmelden" class="text-emerald-400 hover:underline">Zurück zur Anmeldung</a>
	</p>
</div>
