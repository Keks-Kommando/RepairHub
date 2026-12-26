<script lang="ts">
	import { enhance } from '$app/forms';
	import { untrack } from 'svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import PlzCityFields from '#lib/components/PlzCityFields.svelte';
	import Eye from 'phosphor-svelte/lib/Eye';
	import Wallet from 'phosphor-svelte/lib/Wallet';
	import Toolbox from 'phosphor-svelte/lib/Toolbox';
	import GearSix from 'phosphor-svelte/lib/GearSix';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import House from 'phosphor-svelte/lib/House';
	import LockSimple from 'phosphor-svelte/lib/LockSimple';
	import { handoverLabels, handoverModes } from '#lib/handover.ts';
	import { MAX_SERVICE_RADIUS_KM, repairerKindLabels } from '#lib/schemas/repairer.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const AVATAR_SIZE_PX = 256;

	const profile = $derived(data.profile);
	const values = $derived(form?.values ?? profile);
	const errors = $derived<Record<string, string>>(form?.errors ?? {});

	// Private address (#17, #45): what was submitted after an error, else what's saved.
	const addressValues = $derived(
		form?.addressValues ?? {
			street: data.addresses.main?.street ?? '',
			houseNumber: data.addresses.main?.houseNumber ?? '',
			plz: data.addresses.main?.plz ?? '',
			city: data.addresses.main?.city ?? '',
			hasShipping: Boolean(data.addresses.shipping),
			shippingStreet: data.addresses.shipping?.street ?? '',
			shippingHouseNumber: data.addresses.shipping?.houseNumber ?? '',
			shippingPlz: data.addresses.shipping?.plz ?? '',
			shippingCity: data.addresses.shipping?.city ?? ''
		}
	);
	const addressErrors = $derived<Record<string, string>>(form?.addressErrors ?? {});
	// Follows the saved/submitted value, but the checkbox can change it.
	let hasShipping = $derived(addressValues.hasShipping);

	// The repairer form (#30): what was submitted after an error, else what's saved.
	const repairer = $derived(
		form?.repairerValues ?? {
			...data.repairer,
			companyName: data.repairer.companyName ?? '',
			vatId: data.repairer.vatId ?? '',
			description: data.repairer.description ?? '',
			serviceRadiusKm: data.repairer.serviceRadiusKm?.toString() ?? ''
		}
	);
	const repairerErrors = $derived<Record<string, string>>(form?.repairerErrors ?? {});
	// Local state so the fields open and close without a round trip. Starts from the data (also
	// for server rendering, where effects don't run) and follows it after each save.
	let repairerEnabled = $state(untrack(() => repairer.enabled));
	let kind = $state(untrack(() => repairer.kind));
	$effect.pre(() => {
		repairerEnabled = repairer.enabled;
		kind = repairer.kind;
	});

	let avatarInput: HTMLInputElement;
	let preview = $state<string | null>(null);
	let preparing = $state(false);

	/** Crops the chosen photo to a square and shrinks it to 256 px WebP before uploading. */
	async function prepareAvatar() {
		const file = avatarInput.files?.[0];
		if (!file) return;
		preparing = true;
		try {
			const bitmap = await createImageBitmap(file);
			const side = Math.min(bitmap.width, bitmap.height);
			const canvas = document.createElement('canvas');
			canvas.width = canvas.height = AVATAR_SIZE_PX;
			canvas
				.getContext('2d')!
				.drawImage(
					bitmap,
					(bitmap.width - side) / 2,
					(bitmap.height - side) / 2,
					side,
					side,
					0,
					0,
					AVATAR_SIZE_PX,
					AVATAR_SIZE_PX
				);
			const blob = await new Promise<Blob | null>((resolve) =>
				canvas.toBlob(resolve, 'image/webp', 0.85)
			);
			if (!blob) return;
			const transfer = new DataTransfer();
			transfer.items.add(new File([blob], 'avatar.webp', { type: blob.type }));
			avatarInput.files = transfer.files;
			if (preview) URL.revokeObjectURL(preview);
			preview = URL.createObjectURL(blob);
		} catch {
			// Browser can't read this format (e.g. HEIC outside Safari): the server will reject it.
		} finally {
			preparing = false;
		}
	}
</script>

<svelte:head><title>Mein Profil – RepairHub</title></svelte:head>

{#snippet repairerError(field: string)}
	{#if repairerErrors[field]}
		<p class="mt-1 text-sm text-red-400" role="alert">{repairerErrors[field]}</p>
	{/if}
{/snippet}

{#snippet addressFields(
	prefix: '' | 'shipping',
	street: string,
	houseNumber: string,
	plz: string,
	city: string
)}
	{@const name = (field: string) =>
		prefix ? `${prefix}${field[0].toUpperCase()}${field.slice(1)}` : field}
	<div class="grid gap-4 sm:grid-cols-[1fr_7rem]">
		<label class="block">
			<span class="text-sm font-medium">Straße</span>
			<input
				name={name('street')}
				maxlength="100"
				autocomplete={prefix ? 'shipping address-line1' : 'address-line1'}
				value={street}
				class="mt-1 w-full rounded-md border-edge"
			/>
			{#if addressErrors[name('street')]}
				<p class="mt-1 text-sm text-red-400" role="alert">{addressErrors[name('street')]}</p>
			{/if}
		</label>
		<label class="block">
			<span class="text-sm font-medium">Hausnr.</span>
			<input
				name={name('houseNumber')}
				maxlength="10"
				value={houseNumber}
				class="mt-1 w-full rounded-md border-edge"
			/>
			{#if addressErrors[name('houseNumber')]}
				<p class="mt-1 text-sm text-red-400" role="alert">{addressErrors[name('houseNumber')]}</p>
			{/if}
		</label>
	</div>
	<div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
		<PlzCityFields
			{plz}
			{city}
			plzName={name('plz')}
			cityName={name('city')}
			plzError={addressErrors[name('plz')]}
			cityError={addressErrors[name('city')]}
		/>
	</div>
{/snippet}

{#snippet error(field: string)}
	{#if errors[field]}
		<p class="mt-1 text-sm text-red-400" role="alert">{errors[field]}</p>
	{/if}
{/snippet}

<div class="mx-auto max-w-2xl space-y-6">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h1 class="text-3xl font-semibold tracking-tight">Mein Profil</h1>
		<nav class="flex flex-wrap gap-2" aria-label="Profil">
			{#each [{ href: data.repairer.enabled ? `/reparateure/${profile.id}` : `/nutzer/${profile.id}`, label: 'Öffentliches Profil', icon: Eye }, { href: '/profil/meine-leistungen', label: 'Meine Leistungen', icon: Toolbox }, { href: '/profil/auszahlungen', label: 'Auszahlungen', icon: Wallet }, { href: '/profil/einstellungen', label: 'Einstellungen', icon: GearSix }] as link (link.href)}
				<a
					href={link.href}
					class="flex tap items-center gap-2 rounded-md bg-raised px-3 py-2 text-sm font-semibold text-neutral-100 hover:bg-edge active:scale-[0.98]"
				>
					<link.icon size={16} weight="bold" class="text-neutral-400" />
					{link.label}
				</a>
			{/each}
		</nav>
	</div>

	<section class="rounded-xl bg-surface p-6">
		<h2 class="mb-4 font-semibold">Profilbild</h2>
		<div class="flex flex-wrap items-center gap-6">
			{#if preview}
				<img src={preview} alt="Vorschau" class="size-24 rounded-2xl object-cover" />
			{:else}
				<Avatar name={profile.name} image={profile.image} size="lg" />
			{/if}
			<div class="space-y-3">
				<form
					method="post"
					action="?/avatar"
					enctype="multipart/form-data"
					use:enhance={() =>
						async ({ update }) => {
							await update();
							preview = null;
						}}
					class="flex flex-wrap items-center gap-3"
				>
					<input
						bind:this={avatarInput}
						type="file"
						name="avatar"
						aria-label="Profilbild auswählen"
						accept="image/jpeg,image/png,image/webp,image/heic"
						required
						onchange={prepareAvatar}
						class="text-sm"
					/>
					<button
						disabled={preparing}
						class="rounded-md bg-emerald-400 px-3 py-2 text-sm font-semibold text-neutral-950 hover:bg-emerald-300 disabled:opacity-50"
					>
						Bild speichern
					</button>
				</form>
				{#if profile.image}
					<form method="post" action="?/removeAvatar" use:enhance>
						<button class="text-sm text-neutral-400 hover:text-red-400">Bild entfernen</button>
					</form>
				{/if}
				{#if form && 'message' in form && form.message}
					<p class="text-sm text-red-400" role="alert">{form.message}</p>
				{:else if form && 'saved' in form && form.saved === 'avatar'}
					<p class="text-sm text-emerald-400" role="status">Profilbild gespeichert.</p>
				{/if}
			</div>
		</div>
	</section>

	<form
		method="post"
		action="?/profile"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="space-y-5 rounded-xl bg-surface p-6"
	>
		<h2 class="font-semibold">Angaben</h2>
		<label class="block">
			<span class="text-sm font-medium">Name *</span>
			<input
				name="name"
				required
				maxlength="50"
				autocomplete="name"
				value={values.name}
				class="mt-1 w-full rounded-md border-edge"
			/>
			<span class="text-xs text-neutral-400">Wird öffentlich angezeigt, z. B. „Anna K.“</span>
			{@render error('name')}
		</label>

		<div class="grid gap-4 sm:grid-cols-[8rem_1fr]">
			<PlzCityFields
				plz={values.plz ?? ''}
				city={values.city ?? ''}
				plzError={errors.plz}
				cityError={errors.city}
			/>
		</div>
		<p class="-mt-3 text-xs text-neutral-400">
			Öffentlich, damit andere ungefähr sehen, wo du bist. Deine genaue Adresse fragen wir erst bei
			einem Auftrag ab. Neue Anfragen übernehmen PLZ und Ort automatisch.
		</p>

		<label class="block">
			<span class="text-sm font-medium">Über mich</span>
			<textarea
				name="bio"
				rows="4"
				maxlength="1000"
				placeholder="Was reparierst du gern? Was sollten andere über dich wissen?"
				class="mt-1 w-full rounded-md border-edge">{values.bio ?? ''}</textarea
			>
			{@render error('bio')}
		</label>

		<div class="flex items-center gap-4">
			<button
				class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Speichern
			</button>
			{#if form && 'saved' in form && form.saved === 'profile'}
				<span class="text-sm text-emerald-400" role="status">Gespeichert.</span>
			{/if}
		</div>
	</form>
	<form
		id="adresse"
		method="post"
		action="?/address"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="scroll-mt-24 space-y-5 rounded-xl bg-surface p-6"
	>
		<div class="flex items-start gap-3">
			<House size={22} weight="duotone" class="mt-0.5 shrink-0 text-emerald-400" />
			<div>
				<h2 class="font-semibold">Adresse</h2>
				<p class="mt-1 flex items-start gap-1.5 text-sm text-neutral-400">
					<LockSimple size={14} weight="bold" class="mt-0.5 shrink-0" />
					Privat. Nur wer mit dir einen bezahlten Auftrag hat, sieht sie, und nur wenn die Übergabe sie
					braucht (Versand, Abgabe, Vor-Ort-Service). Nie auf öffentlichen Seiten.
				</p>
			</div>
		</div>

		{@render addressFields(
			'',
			addressValues.street,
			addressValues.houseNumber,
			addressValues.plz,
			addressValues.city
		)}

		<label class="flex items-center gap-2 text-sm">
			<input
				type="checkbox"
				name="hasShipping"
				bind:checked={hasShipping}
				class="rounded border-edge"
			/>
			Abweichende Versandadresse (z. B. Arbeit oder Packstation)
		</label>
		{#if hasShipping}
			<div class="space-y-4 border-l-2 border-edge pl-4">
				<p class="text-xs text-neutral-400">
					Wird bei Versand-Aufträgen statt der Adresse oben gezeigt. Für Vor-Ort-Service und Abgabe
					gilt immer die Adresse oben.
				</p>
				{@render addressFields(
					'shipping',
					addressValues.shippingStreet,
					addressValues.shippingHouseNumber,
					addressValues.shippingPlz,
					addressValues.shippingCity
				)}
			</div>
		{/if}

		<div class="flex items-center gap-4">
			<button
				class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Speichern
			</button>
			{#if form && 'saved' in form && form.saved === 'address'}
				<span class="text-sm text-emerald-400" role="status">Gespeichert.</span>
			{/if}
		</div>
	</form>

	<form
		method="post"
		action="?/repairer"
		use:enhance={() =>
			({ update }) =>
				update({ reset: false })}
		class="space-y-5 rounded-xl bg-surface p-6"
	>
		<div class="flex items-start gap-3">
			<Wrench size={22} weight="duotone" class="mt-0.5 shrink-0 text-emerald-400" />
			<div class="flex-1">
				<h2 class="font-semibold">Reparateur-Profil</h2>
				<p class="text-sm text-neutral-400">
					Zeig, was du reparierst. Angebote abgeben kannst du auch ohne, aber mit Profil wissen
					Auftraggeber, mit wem sie es zu tun haben.
				</p>
			</div>
		</div>

		<label class="flex items-center gap-3">
			<input
				type="checkbox"
				name="enabled"
				bind:checked={repairerEnabled}
				class="rounded border-edge text-emerald-400"
			/>
			<span class="font-medium">Ich repariere auch</span>
		</label>

		{#if repairerEnabled}
			<fieldset>
				<legend class="text-sm font-medium">Ich biete Reparaturen an als</legend>
				<div class="mt-2 flex flex-wrap gap-4">
					{#each Object.entries(repairerKindLabels) as [value, label] (value)}
						<label class="flex items-center gap-2 text-sm">
							<input
								type="radio"
								name="kind"
								{value}
								bind:group={kind}
								class="border-edge text-emerald-400"
							/>
							{label}
						</label>
					{/each}
				</div>
				{@render repairerError('kind')}
			</fieldset>

			{#if kind === 'business'}
				<div class="grid gap-4 sm:grid-cols-2">
					<label class="block">
						<span class="text-sm font-medium">Firmenname *</span>
						<input
							name="companyName"
							maxlength="100"
							autocomplete="organization"
							value={repairer.companyName}
							class="mt-1 w-full rounded-md border-edge"
						/>
						{@render repairerError('companyName')}
					</label>
					<label class="block">
						<span class="text-sm font-medium">USt-IdNr. (optional)</span>
						<input
							name="vatId"
							maxlength="20"
							placeholder="DE123456789"
							value={repairer.vatId}
							class="mt-1 w-full rounded-md border-edge"
						/>
						<span class="text-xs text-neutral-400">Wird nicht öffentlich angezeigt.</span>
						{@render repairerError('vatId')}
					</label>
				</div>
			{:else}
				<!-- Kept when switching to private, so nothing typed is lost before saving. -->
				<input type="hidden" name="companyName" value={repairer.companyName} />
				<input type="hidden" name="vatId" value={repairer.vatId} />
			{/if}

			<label class="block">
				<span class="text-sm font-medium">Erfahrung und Leistungen</span>
				<textarea
					name="description"
					rows="4"
					maxlength="2000"
					placeholder="Was reparierst du, seit wann, mit welchem Werkzeug? Was machst du nicht?"
					class="mt-1 w-full rounded-md border-edge">{repairer.description}</textarea
				>
				{@render repairerError('description')}
			</label>

			<fieldset>
				<legend class="text-sm font-medium">Kategorien *</legend>
				<div class="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2">
					{#each data.categories as cat (cat.id)}
						<div>
							<label class="flex items-center gap-2 text-sm font-medium">
								<input
									type="checkbox"
									name="categoryIds"
									value={cat.id}
									checked={repairer.categoryIds.includes(cat.id)}
									class="rounded border-edge text-emerald-400"
								/>
								{cat.name}
							</label>
							{#each cat.children as child (child.id)}
								<label class="mt-1 ml-6 flex items-center gap-2 text-sm text-neutral-300">
									<input
										type="checkbox"
										name="categoryIds"
										value={child.id}
										checked={repairer.categoryIds.includes(child.id)}
										class="rounded border-edge text-emerald-400"
									/>
									{child.name}
								</label>
							{/each}
						</div>
					{/each}
				</div>
				{@render repairerError('categoryIds')}
			</fieldset>

			<fieldset>
				<legend class="text-sm font-medium">Übergabe *</legend>
				<div class="mt-2 flex flex-wrap gap-4">
					{#each handoverModes as mode (mode)}
						<label class="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								name="handoverModes"
								value={mode}
								checked={repairer.handoverModes.includes(mode)}
								class="rounded border-edge text-emerald-400"
							/>
							{handoverLabels[mode]}
						</label>
					{/each}
				</div>
				{@render repairerError('handoverModes')}
			</fieldset>

			<label class="block">
				<span class="text-sm font-medium">Einsatzradius</span>
				<div class="mt-1 flex items-center gap-2">
					<input
						name="serviceRadiusKm"
						type="number"
						min="1"
						max={MAX_SERVICE_RADIUS_KM}
						step="1"
						value={repairer.serviceRadiusKm}
						class="w-28 rounded-md border-edge"
					/>
					<span class="text-sm text-neutral-300">km</span>
				</div>
				<span class="text-xs text-neutral-400">
					Für Abgabe und Vor-Ort-Service, gemessen ab deiner PLZ{profile.plz
						? ` (${profile.plz} ${profile.city})`
						: ''}.
				</span>
				{#if !profile.plz}
					<span class="block text-xs text-amber-300">
						Trag oben eine PLZ ein, damit Auftraggeber sehen, wo du ungefähr bist.
					</span>
				{/if}
				{@render repairerError('serviceRadiusKm')}
			</label>
		{:else}
			<!-- Switching off keeps what's saved, for switching on again later. -->
			{#each ['kind', 'companyName', 'vatId', 'description', 'serviceRadiusKm'] as const as key (key)}
				<input type="hidden" name={key} value={repairer[key]} />
			{/each}
			{#each repairer.categoryIds as id (id)}
				<input type="hidden" name="categoryIds" value={id} />
			{/each}
			{#each repairer.handoverModes as mode (mode)}
				<input type="hidden" name="handoverModes" value={mode} />
			{/each}
		{/if}

		<div class="flex flex-wrap items-center gap-4">
			<button
				class="rounded-md bg-emerald-400 px-3 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
			>
				Speichern
			</button>
			{#if form && 'saved' in form && form.saved === 'repairer'}
				<span class="text-sm text-emerald-400" role="status">Gespeichert.</span>
			{/if}
			{#if data.repairer.enabled}
				<a
					href="/reparateure/{profile.id}"
					class="text-sm font-medium text-emerald-400 hover:underline"
				>
					Öffentliche Reparateur-Seite ansehen
				</a>
			{/if}
		</div>
	</form>
</div>
