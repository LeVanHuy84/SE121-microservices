import 'reflect-metadata';
import { RiskLevel } from '@repo/dtos';
import { AiService } from './ai.service';

describe('AiService', () => {
  let snapshotModel: any;
  let profileModel: any;
  let riskStateModel: any;
  let notificationService: any;
  let configService: any;
  let service: AiService;
  const originalApiKey = process.env.GROQ_API_KEY;
  const originalFetch = global.fetch;

  const makeQuery = (value: any) => ({
    sort: jest.fn().mockReturnThis(),
    lean: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue(value),
  });

  beforeEach(() => {
    snapshotModel = { findOne: jest.fn(() => makeQuery(null)) };
    profileModel = { findOne: jest.fn(() => makeQuery(null)) };
    riskStateModel = { findOne: jest.fn(() => makeQuery(null)) };
    notificationService = {
      sendNotification: jest.fn().mockResolvedValue(undefined),
    };
    configService = {
      get: jest.fn().mockReturnValue('https://example.com/bot.png'),
    };
    service = new AiService(
      snapshotModel,
      profileModel,
      riskStateModel,
      notificationService,
      configService,
    );
  });

  afterEach(() => {
    process.env.GROQ_API_KEY = originalApiKey;
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('uses fallback advice when GROQ_API_KEY is missing', async () => {
    delete process.env.GROQ_API_KEY;
    const advice = await service.generateAdvice({
      userId: 'u1',
      riskLevel: RiskLevel.MODERATE_RISK,
      riskScore: 0.5,
    } as any);
    expect(advice).toContain('chia sẻ với người bạn tin tưởng');
  });

  it('returns safe generated advice from Groq API', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        choices: [
          { message: { content: 'Hãy hít thở sâu và đi dạo một chút.' } },
        ],
      }),
    }) as any;

    const advice = await service.generateAdvice({
      userId: 'u1',
      riskLevel: RiskLevel.MILD_STRESS,
      riskScore: 0.35,
      negativeRatio: 0.4,
      trend: 'rising',
    } as any);
    expect(advice).toBe('Hãy hít thở sâu và đi dạo một chút.');
  });

  it('blocks unsafe advice with fallback', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({
        choices: [{ message: { content: 'Bạn có dấu hiệu trầm cảm nặng.' } }],
      }),
    }) as any;

    const advice = await service.generateAdvice({
      userId: 'u1',
      riskLevel: RiskLevel.HIGH_RISK,
      riskScore: 0.8,
      negativeRatio: 0.75,
      trend: 'rising',
    } as any);
    expect(advice).toContain('chia sẻ với người bạn tin tưởng');
  });

  it('falls back on 429 rate limit, non-ok response, empty content, and fetch error', async () => {
    process.env.GROQ_API_KEY = 'test-key';
    const ctx: any = {
      userId: 'u1',
      riskLevel: RiskLevel.CRISIS,
      riskScore: 0.9,
      negativeRatio: 0.85,
      trend: 'rising',
    };

    global.fetch = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 429 }) as any;
    expect(await service.generateAdvice(ctx)).toContain('chia sẻ');

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 500,
      text: jest.fn().mockResolvedValue('server error'),
    }) as any;
    expect(await service.generateAdvice(ctx)).toContain('chia sẻ');

    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: jest
        .fn()
        .mockResolvedValue({ choices: [{ message: { content: '   ' } }] }),
    }) as any;
    expect(await service.generateAdvice(ctx)).toContain('chia sẻ');

    global.fetch = jest
      .fn()
      .mockRejectedValueOnce(new Error('network error')) as any;
    expect(await service.generateAdvice(ctx)).toContain('chia sẻ');
  });

  it('builds context and emits risk advice notification', async () => {
    delete process.env.GROQ_API_KEY;
    await service.handleRiskEvent({
      userId: 'u1',
      riskLevel: RiskLevel.CRISIS,
      riskScore: 0.92,
    } as any);

    expect(snapshotModel.findOne).toHaveBeenCalled();
    expect(profileModel.findOne).toHaveBeenCalled();
    expect(riskStateModel.findOne).toHaveBeenCalled();
    expect(notificationService.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        type: 'RISK_ADVICE',
        meta: { priority: 5, maxRetries: 3 },
      }),
    );
  });
});
