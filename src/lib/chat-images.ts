/** Images per chat message (#40). Shared by the chat form and the server check. */
export const MAX_CHAT_IMAGES = 4;

/** Preview text for a message that has only images, e.g. in notifications and the chat list. */
export const IMAGE_ONLY_PREVIEW = '📷 Bild';

/** `chat/<conversationId>/<senderId>/<uuid>.<ext>`: whose chat and whose upload it is. */
const CHAT_IMAGE_PATH = /^chat\/([0-9a-f-]{36})\/([A-Za-z0-9_-]{1,64})\/[0-9a-f-]{36}\.(webp|jpg)$/;

export function chatImagePath(conversationId: string, userId: string, extension: 'webp' | 'jpg') {
	return `chat/${conversationId}/${userId}/${crypto.randomUUID()}.${extension}`;
}

/** Whether the user uploaded this file for this conversation, so they may attach it. */
export function isOwnChatImagePath(path: string, conversationId: string, userId: string) {
	const match = CHAT_IMAGE_PATH.exec(path);
	return match?.[1] === conversationId && match[2] === userId;
}
