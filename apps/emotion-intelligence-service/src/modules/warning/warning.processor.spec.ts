import 'reflect-metadata';
import { RiskLevel } from '@repo/dtos';
import { WarningProcessor } from './warning.processor';

describe('WarningProcessor', () => {
  let warningService: any;
  let eventEmitter: any;
  let processor: WarningProcessor;

  beforeEach(() => {
    warningService = {
      evaluateUserRisk: jest.fn(),
    };
    eventEmitter = {
      emit: jest.fn(),
    };
    processor = new WarningProcessor(warningService, eventEmitter);
  });

  it('emits risk.detected when evaluation says shouldNotify', async () => {
    warningService.evaluateUserRisk.mockResolvedValue({
      userId: 'u1',
      riskLevel: RiskLevel.HIGH_RISK,
      riskScore: 0.85,
      shouldNotify: true,
    });

    await processor.handleSnapshotUpdated({ userId: 'u1' });
    expect(eventEmitter.emit).toHaveBeenCalledWith('risk.detected', {
      userId: 'u1',
      riskLevel: RiskLevel.HIGH_RISK,
      riskScore: 0.85,
    });
  });

  it('throttles repeated snapshot updates within 5 seconds', async () => {
    warningService.evaluateUserRisk.mockResolvedValue({
      userId: 'u1',
      riskLevel: RiskLevel.NORMAL,
      riskScore: 0.1,
      shouldNotify: false,
    });

    await processor.handleSnapshotUpdated({ userId: 'u1' });
    await processor.handleSnapshotUpdated({ userId: 'u1' });
    expect(warningService.evaluateUserRisk).toHaveBeenCalledTimes(1);
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });

  it('bypasses throttle when evaluateUsers is called with force=true', async () => {
    warningService.evaluateUserRisk.mockResolvedValue({
      userId: 'u1',
      riskLevel: RiskLevel.NORMAL,
      riskScore: 0.1,
      shouldNotify: false,
    });

    await processor.evaluateUsers(['u1']);
    await processor.evaluateUsers(['u1']);
    expect(warningService.evaluateUserRisk).toHaveBeenCalledTimes(2);
  });

  it('processes batch users and swallows errors safely', async () => {
    warningService.evaluateUserRisk
      .mockRejectedValueOnce(new Error('fail'))
      .mockResolvedValueOnce({
        userId: 'u2',
        riskLevel: RiskLevel.MODERATE_RISK,
        riskScore: 0.5,
        shouldNotify: true,
      });

    await processor.handleBatch({ userIds: ['u1', 'u2'] });
    expect(eventEmitter.emit).toHaveBeenCalledTimes(1);
    expect(eventEmitter.emit).toHaveBeenCalledWith('risk.detected', {
      userId: 'u2',
      riskLevel: RiskLevel.MODERATE_RISK,
      riskScore: 0.5,
    });
  });
});
