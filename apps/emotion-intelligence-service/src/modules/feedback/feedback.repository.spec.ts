import 'reflect-metadata';
import { TargetType } from '@repo/dtos';
import { FeedbackRepository } from './feedback.repository';

describe('FeedbackRepository', () => {
  const makeQuery = (val: any) => ({
    sort: jest.fn().mockReturnThis(),
    skip: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn(() => {
      const p: any = Promise.resolve(val);
      p.exec = jest.fn().mockResolvedValue(val);
      return p;
    }),
    exec: jest.fn().mockResolvedValue(val),
  });

  function MockFeedbackModel(this: any, data: any) {
    Object.assign(this, data);
    this.save = jest.fn().mockResolvedValue({ _id: 'fb-1', ...data });
  }
  MockFeedbackModel.find = jest.fn();
  MockFeedbackModel.countDocuments = jest.fn();
  MockFeedbackModel.aggregate = jest.fn();

  let repo: FeedbackRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    repo = new FeedbackRepository(MockFeedbackModel as any);
  });

  it('creates feedback and queries by target and userId', async () => {
    const saved = await repo.createFeedback({
      userId: 'u1',
      targetId: 'p1',
      targetType: TargetType.POST,
      isAccurate: true,
      predictedEmotion: 'JOY',
      confidence: 0.9,
      modelVersion: 'v1',
    });
    expect(saved._id).toBe('fb-1');

    MockFeedbackModel.find
      .mockReturnValueOnce(makeQuery([{ _id: 'fb-1' }]))
      .mockReturnValueOnce(makeQuery([{ _id: 'fb-2' }]));
    expect(await repo.findByTarget('u1', 'p1', TargetType.POST)).toHaveLength(
      1,
    );
    expect(await repo.findByUserId('u1')).toHaveLength(1);
  });

  it('lists feedbacks with optional isAccurate filter', async () => {
    MockFeedbackModel.find.mockReturnValueOnce(makeQuery([{ _id: 'fb-1' }]));
    MockFeedbackModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(1),
    });
    const res = await repo.listFeedbacks(1, 10, true);
    expect(res.total).toBe(1);
    expect(res.items).toHaveLength(1);
  });

  it('computes accuracySummary including mismatch pairs', async () => {
    MockFeedbackModel.countDocuments
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(10) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(8) });
    MockFeedbackModel.aggregate.mockReturnValueOnce({
      exec: jest
        .fn()
        .mockResolvedValue([
          { predicted: 'SADNESS', expected: 'JOY', count: 2 },
        ]),
    });

    const summary = await repo.accuracySummary();
    expect(summary.accuracyRate).toBe(0.8);
    expect(summary.inaccurateCount).toBe(2);
    expect(summary.topMismatchPairs).toHaveLength(1);
  });
});
