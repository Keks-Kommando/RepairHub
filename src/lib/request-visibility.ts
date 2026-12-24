/**
 * Who may see and quote on a repair request (Technical.md 3.3). A public request is listed for
 * every repairer. A direct request (#35) was sent from a service listing: only its owner, the
 * repairer it is addressed to and admins see it, and only that repairer can quote. It never
 * shows up in browse, search, the map or other repairers' views; the SQL side of that rule is
 * `visibility = 'public'` in every list query (see `listOpenRequests`).
 */

export type RequestVisibility = 'public' | 'direct';

export type VisibilityFacts = {
	customerId: string;
	visibility: RequestVisibility;
	/** Set for direct requests; null if that account is gone. */
	targetRepairerId: string | null;
	/** Hidden by an admin after a report (#52). */
	hiddenAt: Date | null;
};

export type Viewer = { id: string; isAdmin?: boolean } | null | undefined;

/** Whether the viewer may open the request page at all. */
export function canViewRequest(request: VisibilityFacts, viewer: Viewer): boolean {
	if (viewer && (viewer.id === request.customerId || viewer.isAdmin)) return true;
	if (request.hiddenAt) return false;
	if (request.visibility === 'public') return true;
	return Boolean(viewer && request.targetRepairerId && viewer.id === request.targetRepairerId);
}

/**
 * Whether this repairer may quote on (or start a chat about) the request, as far as visibility
 * goes. Status, ban and payout checks come on top. Admins don't get an exception here.
 */
export function canQuoteOnRequest(request: VisibilityFacts, repairerId: string): boolean {
	if (repairerId === request.customerId || request.hiddenAt) return false;
	if (request.visibility === 'public') return true;
	return request.targetRepairerId !== null && request.targetRepairerId === repairerId;
}
