<script lang="ts">
	import { enhance } from '$app/forms';
	import { fieldAria } from '#lib/field-aria.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const errors = $derived<Record<string, string>>(
		(form && 'errors' in form ? form.errors : undefined) ?? {}
	);
	const invalid = $derived(data.invalid || Boolean(form && 'invalid' in form));
</script>

<svelte:head><title>Neues Passwort – RepairHub</title></svelte:head>

<div class="mx-auto max-w-sm">
	<h1 class="mb-6 text-3xl font-semibold tracking-tight">Neues Passwort</h1>
	{#if invalid}
		<div class="space-y-4 rounded-xl bg-surface p-6 text-sm text-neutral-300">
			<p>
				Der Link ist ungültig, abgelaufen oder wurde schon benutzt. Fordere einfach einen neuen an.
			</p>
			<a
				href="/passwort-vergessen"
				class="inline-block rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Neuen Link anfordern
			</a>
		</div>
	{:else}
		<form method="post" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
			<input type="hidden" name="token" value={data.token} />
			<label class="block">
				<span class="text-sm font-medium">Neues Passwort</span>
				<input
					type="password"
					name="newPassword"
					{...fieldAria(errors.newPassword, 'new-password-error')}
					required
					minlength="8"
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if errors.newPassword}
					<span id="new-password-error" class="text-sm text-red-400" role="alert"
						>{errors.newPassword}</span
					>
				{/if}
			</label>
			<label class="block">
				<span class="text-sm font-medium">Wiederholen</span>
				<input
					type="password"
					name="confirmPassword"
					{...fieldAria(errors.confirmPassword, 'confirm-password-error')}
					required
					autocomplete="new-password"
					class="mt-1 w-full rounded-md border-edge"
				/>
				{#if errors.confirmPassword}
					<span id="confirm-password-error" class="text-sm text-red-400" role="alert"
						>{errors.confirmPassword}</span
					>
				{/if}
			</label>
			<button
				class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Passwort speichern
			</button>
			<p class="text-xs text-neutral-500">Danach bist du auf allen Geräten abgemeldet.</p>
		</form>
	{/if}
</div>
