import 'reflect-metadata';
jest.mock('./media/stream-media.provider', () => ({
  StreamMediaProvider: class {},
}));
import { CallController } from './call.controller';

describe('CallController', () => {
  let callService: any;
  let streamMediaProvider: any;
  let controller: CallController;

  beforeEach(() => {
    callService = {
      getCallById: jest.fn().mockResolvedValue({ id: 'c1' }),
      createCall: jest.fn().mockResolvedValue({ id: 'c1' }),
      acceptCall: jest.fn().mockResolvedValue({ ok: true }),
      rejectCall: jest.fn().mockResolvedValue({ ok: true }),
      endCall: jest.fn().mockResolvedValue({ ok: true }),
      joinCall: jest.fn().mockResolvedValue({ ok: true }),
      leaveCall: jest.fn().mockResolvedValue({ ok: true }),
      kickCallParticipant: jest.fn().mockResolvedValue({ ok: true }),
      handleStreamCallEndedWebhook: jest.fn().mockResolvedValue({ ok: true }),
    };
    streamMediaProvider = {
      issueUserToken: jest.fn().mockResolvedValue('tok-123'),
    };
    controller = new CallController(callService, streamMediaProvider);
  });

  it('delegates all call RPC handlers and webhook', async () => {
    expect(await controller.getCallById({ callId: 'c1' })).toEqual({
      id: 'c1',
    });
    expect(
      await controller.createCall({ userId: 'u1', dto: {} as any }),
    ).toEqual({ id: 'c1' });
    expect(
      await controller.acceptCall({ userId: 'u1', dto: { callId: 'c1' } }),
    ).toEqual({ ok: true });
    expect(
      await controller.rejectCall({ userId: 'u1', dto: { callId: 'c1' } }),
    ).toEqual({ ok: true });
    expect(
      await controller.endCall({ userId: 'u1', dto: { callId: 'c1' } }),
    ).toEqual({ ok: true });
    expect(
      await controller.joinCall({ userId: 'u1', dto: { callId: 'c1' } }),
    ).toEqual({ ok: true });
    expect(
      await controller.leaveCall({ userId: 'u1', dto: { callId: 'c1' } }),
    ).toEqual({ ok: true });
    expect(
      await controller.kickCallParticipant({
        userId: 'u1',
        dto: { callId: 'c1', targetUserId: 'u2' },
      }),
    ).toEqual({ ok: true });
    expect(await controller.issueUserMediaToken({ userId: 'u1' })).toEqual({
      token: 'tok-123',
    });
    expect(
      await controller.handleStreamCallEndedWebhook({ callId: 'c1' }),
    ).toEqual({ ok: true });
  });
});
