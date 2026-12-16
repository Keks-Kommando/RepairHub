// Deleting the own account (#16): what the user has to type, shared by the form and the action.
export const DELETE_WORD = 'LÖSCHEN';

/** Whether the typed confirmation matches (surrounding spaces don't matter, case does). */
export function isDeleteConfirmed(typed: string | null | undefined) {
	return (typed ?? '').trim() === DELETE_WORD;
}
