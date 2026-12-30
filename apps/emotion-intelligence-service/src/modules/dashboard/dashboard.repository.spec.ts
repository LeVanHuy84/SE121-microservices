import 'reflect-metadata';
import { EmotionTimeWindow, RiskLevel, TargetType } from '@repo/dtos';
import { DashboardRepository } from './dashboard.repository';

describe('DashboardRepository', () => {
  const makeQuery = (value: any) => ({
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  });

  const makeModel = () => ({
    findOne: jest.fn(() => makeQuery(null)),
    find: jest.fn(() => makeQuery([])),
    countDocuments: jest.fn(() => ({ exec: jest.fn().mockResolvedValue(0) })),
    aggregate: jest.fn(() => ({
      exec: jest.fn().mockResolvedValue([]),
      then: (res: any, rej: any) => Promise.resolve([]).then(res, rej),
    })),
  });

  let riskStateModel: any;
  let profileModel: any;
  let snapshotModel: any;
  let analyticsSnapshotModel: any;
  let resourceModel: any;
  let hotlineModel: any;
  let interventionLogModel: any;
  let feedbackModel: any;
  let repo: DashboardRepository;

  beforeEach(() => {
    riskStateModel = makeModel();
    profileModel = makeModel();
    snapshotModel = makeModel();
    analyticsSnapshotModel = makeModel();
    resourceModel = makeModel();
    hotlineModel = makeModel();
    interventionLogModel = makeModel();
    feedbackModel = makeModel();
    repo = new DashboardRepository(
      riskStateModel,
      profileModel,
      snapshotModel,
      analyticsSnapshotModel,
      resourceModel,
      hotlineModel,
      interventionLogModel,
      feedbackModel,
    );
  });

  it('finds risk state, profile, summary snapshots, trend, and distribution', async () => {
    riskStateModel.findOne.mockReturnValueOnce(
      makeQuery({ riskLevel: RiskLevel.HIGH_RISK, riskScore: 0.8 }),
    );
    expect((await repo.findRiskStateByUserId('u1'))?.riskLevel).toBe(
      RiskLevel.HIGH_RISK,
    );

    profileModel.findOne.mockReturnValueOnce(
      makeQuery({ emotionMomentum: 0.2 }),
    );
    expect((await repo.findProfileByUserId('u1'))?.emotionMomentum).toBe(0.2);

    snapshotModel.findOne
      .mockReturnValueOnce(makeQuery({ negativeRatio: 0.4 }))
      .mockReturnValueOnce(makeQuery({ baselineNegativeRatio: 0.3 }));
    const summary = await repo.findSummarySnapshots('u1');
    expect(summary.snapshot1d?.negativeRatio).toBe(0.4);
    expect(summary.snapshot30d?.baselineNegativeRatio).toBe(0.3);

    snapshotModel.find.mockReturnValueOnce(makeQuery([{ negativeRatio: 0.5 }]));
    expect(
      await repo.findLatestSnapshots('u1', EmotionTimeWindow.ONE_DAY, 5),
    ).toHaveLength(1);

    snapshotModel.findOne.mockReturnValueOnce(
      makeQuery({ emotionDistribution: { joy: 1 } }),
    );
    expect(
      (
        await repo.findLatestSnapshotByWindow(
          'u1',
          EmotionTimeWindow.SEVEN_DAYS,
        )
      )?.emotionDistribution,
    ).toEqual({ joy: 1 });
  });

  it('maps insights data and falls back to nulls', async () => {
    profileModel.findOne.mockReturnValueOnce(
      makeQuery({ recentNegativityScore: 0.6 }),
    );
    riskStateModel.findOne.mockReturnValueOnce(
      makeQuery({ riskLevel: RiskLevel.MODERATE_RISK, riskScore: 0.5 }),
    );
    snapshotModel.findOne.mockReturnValueOnce(
      makeQuery({ negativeRatio: 0.4 }),
    );
    const data = await repo.getInsightsData('u1');
    expect(data.profile?.recentNegativityScore).toBe(0.6);
    expect(data.riskState?.riskLevel).toBe(RiskLevel.MODERATE_RISK);
    expect(data.snapshot1d?.negativeRatio).toBe(0.4);

    const empty = await repo.getInsightsData('u2');
    expect(empty).toEqual({ profile: null, riskState: null, snapshot1d: null });
  });

  it('queries history by cursor', async () => {
    analyticsSnapshotModel.find.mockReturnValueOnce(
      makeQuery([{ targetId: 'p1', targetType: TargetType.POST }]),
    );
    const rows = await repo.findHistoryByUserCursor('u1', 10, 'cursor-id');
    expect(rows).toHaveLength(1);
    expect(analyticsSnapshotModel.find).toHaveBeenCalledWith(
      { userId: 'u1', _id: { $lt: 'cursor-id' } },
      expect.any(Object),
    );
  });

  it('aggregates admin overview distributions accurately', async () => {
    analyticsSnapshotModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(100),
    });
    interventionLogModel.countDocuments.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue(10),
    });
    resourceModel.countDocuments
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(4) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(6) });
    hotlineModel.countDocuments
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(2) })
      .mockReturnValueOnce({ exec: jest.fn().mockResolvedValue(3) });
    feedbackModel.aggregate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue([{ total: 20, accurate: 16 }]),
    });
    analyticsSnapshotModel.aggregate
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue([
          { _id: 'happy', count: 5 },
          { _id: 'sad', count: 3 },
          { _id: 'angry', count: 2 },
          { _id: 'fear', count: 1 },
          { _id: 'disgust', count: 1 },
          { _id: 'surprise', count: 1 },
          { _id: 'other', count: 2 },
        ]),
      })
      .mockReturnValueOnce({
        exec: jest.fn().mockResolvedValue([
          { _id: 'POST', count: 8 },
          { _id: 'COMMENT', count: 4 },
        ]),
      });
    riskStateModel.aggregate.mockReturnValueOnce({
      exec: jest.fn().mockResolvedValue([
        { _id: 'critical', count: 1 },
        { _id: 'high', count: 2 },
        { _id: 'medium', count: 3 },
        { _id: 'low', count: 4 },
        { _id: 'normal', count: 5 },
      ]),
    });

    const overview = await repo.getOverview();
    expect(overview.totalAnalyzedSnapshots).toBe(100);
    expect(overview.activeInterventionResources).toBe(6);
    expect(overview.aiAccuracyRate).toBe(0.8);
    expect(overview.emotionDistribution.joy).toBe(5);
    expect(overview.riskDistribution.totalUsers).toBe(15);
    expect(overview.targetTypeDistribution).toEqual({
      posts: 8,
      comments: 4,
      total: 12,
    });
  });

  it('builds dashboard chart filling missing days and clamping range', async () => {
    analyticsSnapshotModel.aggregate.mockResolvedValueOnce([
      { _id: { day: '2026-12-01', emotion: 'happy' }, count: 2 },
      { _id: { day: '2026-12-01', emotion: 'sad' }, count: 1 },
      { _id: { day: '2026-12-01', emotion: 'angry' }, count: 1 },
      { _id: { day: '2026-12-01', emotion: 'fear' }, count: 1 },
      { _id: { day: '2026-12-01', emotion: 'disgust' }, count: 1 },
      { _id: { day: '2026-12-01', emotion: 'surprise' }, count: 1 },
      { _id: { day: '2026-12-01', emotion: 'neutral' }, count: 3 },
    ]);

    const chart = await repo.getDashboardChart({
      from: '2026-12-01',
      to: '2026-12-02',
    });
    expect(chart.length).toBeGreaterThanOrEqual(2);
    const dec1 = chart.find((c) => c.date === '2026-12-01');
    expect(dec1?.joy).toBe(2);
    expect(dec1?.neutral).toBe(3);
  });
});
