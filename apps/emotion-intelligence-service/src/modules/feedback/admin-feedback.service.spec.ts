import 'reflect-metadata';
import { RpcException } from '@nestjs/microservices';
import { AdminFeedbackService } from './admin-feedback.service';

describe('AdminFeedbackService', () => {
  let repo: any;
  let service: AdminFeedbackService;

  beforeEach(() => {
    repo = {
      listFeedbacks: jest.fn(),
      accuracySummary: jest.fn(),
    };
    service = new AdminFeedbackService(repo);
  });

  it('lists feedbacks with pagination defaults and wraps errors in RpcException', async () => {
    repo.listFeedbacks.mockResolvedValueOnce({
      items: [{ id: 'f1', isAccurate: true }],
      total: 1,
      page: 1,
      limit: 20,
    });
    const res = await service.list({});
    expect(res.total).toBe(1);
    expect(res.data).toHaveLength(1);

    repo.listFeedbacks.mockRejectedValueOnce(new Error('db fail'));
    await expect(service.list({})).rejects.toThrow(RpcException);
  });

  it('returns accuracy summary and wraps errors in RpcException', async () => {
    repo.accuracySummary.mockResolvedValueOnce({ total: 10, accuracy: 0.9 });
    expect(await service.accuracy()).toEqual({ total: 10, accuracy: 0.9 });

    repo.accuracySummary.mockRejectedValueOnce(new Error('db fail'));
    await expect(service.accuracy()).rejects.toThrow(RpcException);
  });
});
