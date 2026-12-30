import 'reflect-metadata';
import { ConversationController } from './conversation.controller';

describe('ConversationController', () => {
  let conversationService: any;
  let controller: ConversationController;

  beforeEach(() => {
    conversationService = {
      getConversations: jest.fn().mockResolvedValue([]),
      getConversationById: jest.fn().mockResolvedValue({ id: 'c1' }),
      createConversation: jest.fn().mockResolvedValue({ id: 'c1' }),
      updateConversation: jest.fn().mockResolvedValue({ id: 'c1' }),
      hideConversationForUser: jest.fn().mockResolvedValue({ ok: true }),
      unhideConversationForUser: jest.fn().mockResolvedValue({ ok: true }),
      leaveConversation: jest.fn().mockResolvedValue({ ok: true }),
      deleteConversation: jest.fn().mockResolvedValue({ ok: true }),
      markConversationAsRead: jest.fn().mockResolvedValue({ ok: true }),
    };
    controller = new ConversationController(conversationService);
  });

  it('delegates all conversation RPC handlers', async () => {
    expect(
      await controller.getConversations({ userId: 'u1', query: {} as any }),
    ).toEqual([]);
    expect(
      await controller.getConversationById({
        userId: 'u1',
        conversationId: 'c1',
      }),
    ).toEqual({ id: 'c1' });
    expect(
      await controller.createConversation({ userId: 'u1', dto: {} as any }),
    ).toEqual({ id: 'c1' });
    expect(
      await controller.updateConversation({
        userId: 'u1',
        conversationId: 'c1',
        dto: {} as any,
      }),
    ).toEqual({ id: 'c1' });
    expect(
      await controller.hideConversation({ userId: 'u1', conversationId: 'c1' }),
    ).toEqual({ ok: true });
    expect(
      await controller.unhideConversation({
        userId: 'u1',
        conversationId: 'c1',
      }),
    ).toEqual({ ok: true });
    expect(
      await controller.leaveConversation({
        userId: 'u1',
        conversationId: 'c1',
      }),
    ).toEqual({ ok: true });
    expect(
      await controller.deleteConversation({
        userId: 'u1',
        conversationId: 'c1',
      }),
    ).toEqual({ ok: true });
    expect(
      await controller.markConversationAsRead({
        userId: 'u1',
        conversationId: 'c1',
        lastMessageId: 'm1',
      }),
    ).toEqual({ ok: true });
  });
});
