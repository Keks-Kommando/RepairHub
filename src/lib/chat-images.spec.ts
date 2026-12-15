import { describe, expect, it } from 'vitest';
import { chatImagePath, isOwnChatImagePath } from './chat-images.ts';

const convo = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const user = 'CIML2ghZ6VSjuZtHzShwSbXssNXtnThs';

describe('chat image paths', () => {
	it('accepts a path made for this chat and user', () => {
		const path = chatImagePath(convo, user, 'webp');
		expect(path).toMatch(/^chat\/1{8}-.*\/CIML2ghZ6VSjuZtHzShwSbXssNXtnThs\/[0-9a-f-]{36}\.webp$/);
		expect(isOwnChatImagePath(path, convo, user)).toBe(true);
	});

	it("refuses another chat's or another user's file", () => {
		const path = chatImagePath(convo, user, 'jpg');
		expect(isOwnChatImagePath(path, other, user)).toBe(false);
		expect(isOwnChatImagePath(path, convo, 'someoneElse')).toBe(false);
	});

	it('refuses request photos and tricks with the path', () => {
		expect(isOwnChatImagePath(`${user}/${convo}.webp`, convo, user)).toBe(false);
		expect(isOwnChatImagePath(`chat/${convo}/${user}/../x/${convo}.webp`, convo, user)).toBe(false);
		expect(isOwnChatImagePath(`chat/${convo}/${user}/${convo}.png`, convo, user)).toBe(false);
	});
});
