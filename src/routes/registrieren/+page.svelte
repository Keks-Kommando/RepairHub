<script lang="ts">
	import { enhance } from '$app/forms';
	import { fieldAria } from '#lib/field-aria.ts';
	import { page } from '$app/state';
	import GoogleButton from '#lib/components/GoogleButton.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	/** The message, if it is about this field. */
	const errorFor = (field: string) =>
		form && 'field' in form && form.field === field ? form.message : '';
</script>

<svelte:head><title>Registrieren – RepairHub</title></svelte:head>

<div class="mx-auto max-w-sm">
	<h1 class="mb-6 text-3xl font-semibold tracking-tight">Konto erstellen</h1>
	<form method="post" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
		<label class="block">
			<span class="text-sm font-medium">Name</span>
			<input
				name="name"
				required
				autocomplete="name"
				{...fieldAria(errorFor('name'), 'signup-error')}
				value={form?.name ?? ''}
				class="mt-1 w-full rounded-md border-edge"
			/>
		</label>
		<label class="block">
			<span class="text-sm font-medium">E-Mail</span>
			<input
				type="email"
				name="email"
				required
				autocomplete="email"
				{...fieldAria(errorFor('email'), 'signup-error')}
				value={form?.email ?? ''}
				class="mt-1 w-full rounded-md border-edge"
			/>
		</label>
		<label class="block">
			<span class="text-sm font-medium">Passwort</span>
			<input
				type="password"
				name="password"
				required
				minlength="8"
				autocomplete="new-password"
				aria-invalid={errorFor('password') ? 'true' : undefined}
				aria-describedby={errorFor('password') ? 'password-hint signup-error' : 'password-hint'}
				class="mt-1 w-full rounded-md border-edge"
			/>
			<span id="password-hint" class="text-xs text-neutral-400">Mindestens 8 Zeichen</span>
		</label>
		{#if form?.message}
			<p id="signup-error" class="text-sm text-red-400" role="alert">{form.message}</p>
		{/if}
		<button
			class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Registrieren
		</button>
	</form>
	{#if data.googleEnabled}
		<div class="mt-4 space-y-3">
			<p class="text-center text-xs tracking-wide text-neutral-500 uppercase">oder</p>
			<GoogleButton
				label="Mit Google registrieren"
				redirectTo={page.url.searchParams.get('redirectTo') ?? ''}
			/>
		</div>
	{/if}
	<p class="mt-4 text-center text-xs text-neutral-400">
		Mit der Registrierung akzeptierst du die
		<a href="/agb" class="text-emerald-400 underline underline-offset-2">AGB</a>. Wie wir mit deinen
		Daten umgehen, steht in der
		<a href="/datenschutz" class="text-emerald-400 underline underline-offset-2"
			>Datenschutzerklärung</a
		>.
	</p>
	<p class="mt-4 text-center text-sm text-neutral-300">
		Schon registriert?
		<a href="/anmelden{page.url.search}" class="text-emerald-400 underline underline-offset-2"
			>Anmelden</a
		>
	</p>
</div>
