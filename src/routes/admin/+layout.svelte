<script lang="ts">
	import { page } from '$app/state';
	import Crown from 'phosphor-svelte/lib/Crown';
	import Gauge from 'phosphor-svelte/lib/Gauge';
	import Users from 'phosphor-svelte/lib/Users';
	import Tag from 'phosphor-svelte/lib/Tag';
	import Wrench from 'phosphor-svelte/lib/Wrench';
	import Receipt from 'phosphor-svelte/lib/Receipt';
	import Flask from 'phosphor-svelte/lib/Flask';
	import Flag from 'phosphor-svelte/lib/Flag';
	import Scales from 'phosphor-svelte/lib/Scales';
	import ClockCounterClockwise from 'phosphor-svelte/lib/ClockCounterClockwise';
	import Plugs from 'phosphor-svelte/lib/Plugs';
	import Warning from 'phosphor-svelte/lib/Warning';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const links = $derived([
		{ href: '/admin', label: 'Übersicht', icon: Gauge },
		{ href: '/admin/nutzer', label: 'Nutzer', icon: Users },
		{ href: '/admin/kategorien', label: 'Kategorien', icon: Tag },
		{ href: '/admin/meldungen', label: 'Meldungen', icon: Flag, count: data.openReports },
		{ href: '/admin/streitfaelle', label: 'Streitfälle', icon: Scales, count: data.openDisputes },
		// Super admin only (#64).
		...(data.isSuperAdmin
			? [
					{ href: '/admin/anfragen', label: 'Anfragen', icon: Wrench },
					{ href: '/admin/auftraege', label: 'Aufträge', icon: Receipt },
					{ href: '/admin/testdaten', label: 'Testdaten', icon: Flask },
					{ href: '/admin/einrichtung', label: 'Einrichtung', icon: Plugs },
					{ href: '/admin/protokoll', label: 'Protokoll', icon: ClockCounterClockwise }
				]
			: [])
	]);
</script>

<!-- The admin area sits on its own warm-black surface so it never gets mistaken for the public app. -->
<div class="-mx-4 rounded-2xl bg-admin px-4 pt-6 pb-10 ring-1 ring-edge sm:mx-0 sm:px-8">
	<div class="mb-8 flex flex-wrap items-center gap-x-8 gap-y-4 border-b border-edge pb-4">
		<div class="flex items-center gap-3">
			<span
				class="flex size-10 items-center justify-center rounded-lg bg-emerald-400 text-neutral-950"
			>
				<Crown size={22} weight="fill" />
			</span>
			<div>
				<div class="text-sm font-semibold">{data.isSuperAdmin ? 'Super-Admin' : 'Admin'}</div>
				<div class="text-xs text-neutral-500">Verwaltung von RepairHub</div>
			</div>
		</div>
		<nav class="flex flex-wrap gap-1" aria-label="Admin">
			{#each links as link (link.href)}
				{@const current =
					link.href === '/admin'
						? page.url.pathname === '/admin'
						: page.url.pathname.startsWith(link.href)}
				<a
					href={link.href}
					aria-current={current ? 'page' : undefined}
					class="flex tap items-center gap-2 rounded-md px-3 py-2 text-sm font-medium {current
						? 'bg-raised text-neutral-100'
						: 'text-neutral-400 hover:text-neutral-100'}"
				>
					<link.icon size={16} weight={current ? 'fill' : 'bold'} />
					{link.label}
					{#if 'count' in link && link.count}
						<span
							class="rounded-full bg-red-400 px-1.5 text-xs font-semibold text-neutral-950 tabular-nums"
							>{link.count}</span
						>
					{/if}
				</a>
			{/each}
		</nav>
	</div>

	{#if data.setupMissing.length && !page.url.pathname.startsWith('/admin/einrichtung')}
		<a
			href="/admin/einrichtung"
			class="mb-6 flex items-start gap-3 rounded-xl bg-amber-400/10 p-4 text-sm ring-1 ring-amber-400/30 hover:bg-amber-400/15"
		>
			<Warning size={20} weight="duotone" class="mt-0.5 shrink-0 text-amber-300" />
			<span>
				<strong class="text-amber-200">Nicht eingerichtet: {data.setupMissing.join(', ')}.</strong>
				<span class="text-neutral-300">
					{#if data.setupMissing.includes('E-Mail-Versand')}
						Keine Benachrichtigungen per E-Mail, kein „Passwort vergessen“, keine
						E-Mail-Bestätigung.
					{/if}
					So richtest du es ein →
				</span>
			</span>
		</a>
	{/if}

	{@render children()}
</div>
