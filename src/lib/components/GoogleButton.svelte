<script lang="ts">
	// "Mit Google anmelden" (#12). A plain form (no enhance): the answer is a redirect to Google.
	let { redirectTo = '', label = 'Mit Google anmelden' }: { redirectTo?: string; label?: string } =
		$props();
	const action = $derived(
		`/anmelden/google${redirectTo ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ''}`
	);
</script>

<form method="post" {action}>
	<button
		class="flex w-full items-center justify-center gap-3 rounded-md bg-white py-2 font-semibold text-neutral-900 hover:bg-neutral-200"
	>
		<svg viewBox="0 0 48 48" class="size-5" aria-hidden="true">
			<path
				fill="#EA4335"
				d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.6 13.3l7.8 6C12.3 13.6 17.7 9.5 24 9.5z"
			/>
			<path
				fill="#4285F4"
				d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"
			/>
			<path
				fill="#FBBC05"
				d="M10.4 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.7l7.8-6z"
			/>
			<path
				fill="#34A853"
				d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"
			/>
		</svg>
		{label}
	</button>
</form>
