import 'reflect-metadata';
import { MessageController } from './message.controller';

describe('MessageController', () => {
  let messageService: any;
  let controller: MessageController;

  beforeEach(() => {
    messageService = {
      getMessagesInConversation: jest.fn().mockResolvedValue({ data: [] }),
      sendMessage: jest.fn().mockResolvedValue({ _id: 'm1' }),
      deleteMessage: jest.fn().mockResolvedValue({ ok: true }),
      getMessageById: jest.fn().mockResolvedValue({ _id: 'm1' }),
    };
    controller = new MessageController(messageService);
  });

  it('delegates all message RPC handlers', async () => {
    expect(
      await controller.getMessages({
        userId: 'u1',
        conversationId: 'c1',
        query: { limit: 10 },
      }),
    ).toEqual({ data: [] });
    expect(
      await controller.sendMessage({ userId: 'u1', dto: {} as any }),
    ).toEqual({ _id: 'm1' });
    expect(
      await controller.deleteMessage({ userId: 'u1', messageId: 'm1' }),
    ).toEqual({ ok: true });
    expect(
      await controller.getMessageById({ userId: 'u1', messageId: 'm1' }),
    ).toEqual({ _id: 'm1' });
  });
});
