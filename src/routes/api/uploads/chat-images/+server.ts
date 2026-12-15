import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types';
import { limitUserOrRespond } from '#lib/server/rate-limit.ts';
import { getConversationForUser } from '#lib/server/conversations.ts';
import { DomainError } from '#lib/server/errors.ts';
import { createChatImageUploads, MAX_CHAT_IMAGES, photoTypes } from '#lib/server/storage.ts';

/**
 * Step 1 of sending chat images (#40), like request photos (#22): the browser shrinks them,
 * gets signed upload URLs for the private chat bucket here, uploads, then sends the paths with
 * the message. Only participants of the conversation get upload URLs.
 */
export const POST: RequestHandler = async (event) => {
	const { request, locals } = event;
	const user = locals.user;
	if (!user) error(401, 'Nicht angemeldet');
	await limitUserOrRespond(event, 'upload');

	const body = z
		.object({
			conversationId: z.uuid(),
			types: z
				.array(z.enum(Object.keys(photoTypes) as (keyof typeof photoTypes)[]))
				.min(1)
				.max(MAX_CHAT_IMAGES)
		})
		.safeParse(await request.json().catch(() => null));
	if (!body.success) error(400, 'Ungültige Anfrage');

	const conversation = await getConversationForUser(body.data.conversationId, user.id);
	if (!conversation) error(404, 'Unterhaltung nicht gefunden');

	try {
		return json({
			uploads: await createChatImageUploads(conversation.id, user.id, body.data.types)
		});
	} catch (e) {
		if (e instanceof DomainError) error(503, e.message);
		throw e;
	}
};
