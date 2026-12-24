/**
 * ARIA attributes for a form field that may have an error: marks it invalid and points it at
 * the error text (whose element carries `id`). Spread onto the input: `{...fieldAria(err, id)}`.
 */
export function fieldAria(error: string | null | undefined | false, id: string) {
	return error
		? { 'aria-invalid': 'true' as const, 'aria-describedby': id }
		: { 'aria-invalid': undefined, 'aria-describedby': undefined };
}
