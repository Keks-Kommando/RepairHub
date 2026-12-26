<script lang="ts">
	// Fields of a service listing (#33), shared by "Leistung anlegen" and "Leistung bearbeiten".
	import { handoverLabels, type HandoverMode } from '#lib/handover.ts';
	import { MAX_LISTING_PHOTOS, type ListingFormValues } from '#lib/schemas/listing.ts';
	import type { CategoryGroup } from '#lib/server/requests.ts';
	import { fieldAria } from '#lib/field-aria.ts';
	import PhotoPicker, { type Photo } from './PhotoPicker.svelte';

	let {
		categories,
		values,
		errors,
		allowedModes,
		photos = $bindable(),
		busy = $bindable(false)
	}: {
		categories: CategoryGroup[];
		values: ListingFormValues;
		errors: Record<string, string>;
		/** The handover modes of the repairer profile; a listing offers a subset. */
		allowedModes: HandoverMode[];
		photos: Photo[];
		busy?: boolean;
	} = $props();

	const uid = $props.id();
	const errorId = (field: string) => `${uid}-${field}-error`;
	/** aria-invalid + aria-describedby for a field, while it has an error. */
	const aria = (field: string) => fieldAria(errors[field], errorId(field));
</script>

{#snippet error(field: string)}
	{#if errors[field]}
		<p id={errorId(field)} class="mt-1 text-sm text-red-400" role="alert">{errors[field]}</p>
	{/if}
{/snippet}

<label class="block">
	<span class="text-sm font-medium">Titel *</span>
	<input
		name="title"
		{...aria('title')}
		required
		maxlength="80"
		placeholder="z. B. Displaytausch für iPhone"
		value={values.title}
		class="mt-1 w-full rounded-md border-edge"
	/>
	{@render error('title')}
</label>

<label class="block">
	<span class="text-sm font-medium">Kategorie *</span>
	<select
		name="categoryId"
		{...aria('categoryId')}
		required
		value={values.categoryId}
		class="mt-1 w-full rounded-md border-edge"
	>
		<option value="" disabled>Bitte wählen …</option>
		{#each categories as cat (cat.id)}
			{#if cat.children.length}
				<optgroup label={cat.name}>
					{#each cat.children as child (child.id)}
						<option value={child.id}>{child.name}</option>
					{/each}
				</optgroup>
			{:else}
				<option value={cat.id}>{cat.name}</option>
			{/if}
		{/each}
	</select>
	{@render error('categoryId')}
</label>

<label class="block">
	<span class="text-sm font-medium">Beschreibung *</span>
	<textarea
		name="description"
		{...aria('description')}
		required
		rows="6"
		maxlength="2000"
		placeholder="Was reparierst du, welche Geräte, wie lange dauert es ungefähr, was ist im Preis enthalten?"
		class="mt-1 w-full rounded-md border-edge">{values.description}</textarea
	>
	{@render error('description')}
</label>

<label class="block">
	<span class="text-sm font-medium">Preis (optional)</span>
	<div class="mt-1 flex items-center gap-2">
		<span class="text-neutral-300">ab</span>
		<input
			name="priceFrom"
			{...aria('priceFrom')}
			inputmode="decimal"
			maxlength="12"
			placeholder="49"
			value={values.priceFrom}
			class="w-32 rounded-md border-edge"
		/>
		<span class="text-neutral-300">€</span>
	</div>
	<p class="mt-1 text-xs text-neutral-400">Leer lassen für „Preis auf Anfrage“.</p>
	{@render error('priceFrom')}
</label>

<fieldset aria-describedby={errors.handoverModes ? errorId('handoverModes') : undefined}>
	<legend class="text-sm font-medium">Übergabe *</legend>
	{#if allowedModes.length}
		<div class="mt-2 flex flex-wrap gap-4">
			{#each allowedModes as mode (mode)}
				<label class="flex items-center gap-2">
					<input
						type="checkbox"
						name="handoverModes"
						value={mode}
						checked={values.handoverModes.includes(mode)}
						class="rounded border-edge text-emerald-400"
					/>
					{handoverLabels[mode]}
				</label>
			{/each}
		</div>
		<p class="mt-1 text-xs text-neutral-400">Nur Übergabearten aus deinem Reparateur-Profil.</p>
	{:else}
		<p class="mt-1 text-sm text-amber-300">
			Wähle zuerst in deinem <a href="/profil" class="underline">Reparateur-Profil</a> mindestens eine
			Übergabeart.
		</p>
	{/if}
	{@render error('handoverModes')}
</fieldset>

<div>
	<span class="text-sm font-medium">Beispielfotos (optional, bis zu {MAX_LISTING_PHOTOS})</span>
	<p class="mb-2 text-xs text-neutral-400">
		Zeig frühere Arbeiten. Das erste Foto ist das Titelbild.
	</p>
	<PhotoPicker bind:photos bind:busy max={MAX_LISTING_PHOTOS} />
	{@render error('photos')}
</div>

<label class="flex items-center gap-2">
	<input
		type="checkbox"
		name="isActive"
		checked={values.isActive}
		class="rounded border-edge text-emerald-400"
	/>
	<span class="text-sm">Aktiv (für Kundschaft sichtbar)</span>
</label>
