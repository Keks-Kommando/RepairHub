<script lang="ts">
	import HandWaving from 'phosphor-svelte/lib/HandWaving';
</script>

<svelte:head><title>Auf Wiedersehen – RepairHub</title></svelte:head>

<div class="mx-auto max-w-lg rounded-xl bg-surface p-8 text-center">
	<HandWaving size={40} weight="duotone" class="mx-auto text-emerald-400" />
	<h1 class="mt-4 text-3xl font-semibold tracking-tight">Dein Konto ist gelöscht</h1>
	<p class="mt-3 text-neutral-300">
		Deine Anfragen, Angebote, Fotos, Adresse und Anmeldedaten sind entfernt. Abgeschlossene Aufträge
		und Bewertungen bleiben für die andere Seite und die Buchhaltung erhalten, aber ohne deinen
		Namen, als „Gelöschter Nutzer“.
	</p>
	<p class="mt-3 text-neutral-400">Danke, dass du repariert statt weggeworfen hast.</p>
	<a
		href="/"
		class="mt-6 inline-block rounded-md bg-emerald-400 px-4 py-2 font-semibold text-neutral-950 hover:bg-emerald-300"
	>
		Zur Startseite
	</a>
</div>
