<script lang="ts">
	import { enhance } from '$app/forms';
	import { fieldAria } from '#lib/field-aria.ts';
	import { page } from '$app/state';
	import GoogleButton from '#lib/components/GoogleButton.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	// Wrong e-mail or password: both fields are marked, the message describes them.
	const credentialsError = $derived(form && 'invalid' in form && form.invalid ? form.message : '');
</script>

<svelte:head><title>Anmelden – RepairHub</title></svelte:head>

<div class="mx-auto max-w-sm">
	<h1 class="mb-6 text-3xl font-semibold tracking-tight">Anmelden</h1>
	{#if data.googleError}
		<p class="mb-4 rounded-md bg-red-400/10 p-3 text-sm text-red-300">{data.googleError}</p>
	{/if}
	{#if page.url.searchParams.has('zurueckgesetzt')}
		<p class="mb-4 rounded-md bg-emerald-400/10 p-3 text-sm text-emerald-300">
			Dein Passwort ist geändert. Melde dich jetzt mit dem neuen an.
		</p>
	{/if}
	<form method="post" use:enhance class="space-y-4 rounded-xl bg-surface p-6">
		<label class="block">
			<span class="text-sm font-medium">E-Mail</span>
			<input
				type="email"
				name="email"
				required
				autocomplete="email"
				{...fieldAria(credentialsError, 'login-error')}
				value={form?.email ?? ''}
				class="mt-1 w-full rounded-md border-edge"
			/>
		</label>
		<label class="block">
			<span class="flex items-baseline justify-between text-sm font-medium">
				Passwort
				<a href="/passwort-vergessen" class="text-xs font-normal text-emerald-400 hover:underline"
					>Passwort vergessen?</a
				>
			</span>
			<input
				type="password"
				name="password"
				required
				autocomplete="current-password"
				{...fieldAria(credentialsError, 'login-error')}
				class="mt-1 w-full rounded-md border-edge"
			/>
		</label>
		{#if form?.message}
			<p id="login-error" class="text-sm text-red-400" role="alert">{form.message}</p>
		{/if}
		<button
			class="w-full rounded-md bg-emerald-400 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
		>
			Anmelden
		</button>
	</form>
	{#if data.googleEnabled}
		<div class="mt-4 space-y-3">
			<p class="text-center text-xs tracking-wide text-neutral-500 uppercase">oder</p>
			<GoogleButton redirectTo={page.url.searchParams.get('redirectTo') ?? ''} />
		</div>
	{/if}
	<p class="mt-4 text-center text-sm text-neutral-300">
		Noch kein Konto?
		<a href="/registrieren{page.url.search}" class="text-emerald-400 underline underline-offset-2"
			>Registrieren</a
		>
	</p>
</div>
