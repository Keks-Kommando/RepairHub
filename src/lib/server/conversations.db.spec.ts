import { expect, it, vi } from 'vitest';
import { beforeEach } from 'vitest';
import { listMessages, sendMessage, startConversation } from '#lib/server/conversations.ts';
import { createRepairer, createRequest, createUser, describeDb, resetDb } from '../../test/db.ts';

// Chat images live in Supabase Storage; here every uploaded file is "there".
vi.mock('#lib/server/storage.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/storage.ts')>()),
	verifyChatImage: vi.fn(async () => true)
}));

beforeEach(resetDb);

describeDb('chat images', () => {
	it('keep the size the browser sent, in order; unknown sizes stay empty', async () => {
		const customer = await createUser();
		const repairer = await createRepairer();
		const request = await createRequest(customer.id);
		const conversationId = await startConversation(repairer.id, request.id);
		const image = () => `chat/${conversationId}/${repairer.id}/${crypto.randomUUID()}.webp`;
		const [wide, unknown, tall] = [image(), image(), image()];

		await sendMessage(
			conversationId,
			repairer.id,
			'',
			[wide, unknown, tall],
			[`${tall}=600x1600`, `${unknown}=0x0`, `${wide}=1600x900`, `${image()}=5x5`]
		);
		await sendMessage(conversationId, repairer.id, 'Ohne Bild');
		const [withImages, textOnly] = await listMessages(conversationId);
		expect(withImages.images.map(({ width, height }) => [width, height])).toEqual([
			[1600, 900],
			[null, null],
			[600, 1600]
		]);
		expect(withImages.images.every((i) => typeof i.id === 'string')).toBe(true);
		expect(textOnly.images).toEqual([]);
	});
});
