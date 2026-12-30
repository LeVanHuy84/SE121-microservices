import "reflect-metadata";
import { ReactionType, StatsEventType, TargetType } from "@repo/dtos";
import { StatsBatchScheduler } from "./stats.batch.scheduler";

describe("StatsBatchScheduler", () => {
  it("skips flushing when no stats are buffered", async () => {
    const buffer = {
      getAllBufferedStats: jest.fn().mockResolvedValue({}),
      clearMultipleBuffers: jest.fn(),
    };
    const outboxRepo = { create: jest.fn(), save: jest.fn() };
    const postRepo = { find: jest.fn() };
    const scheduler = new StatsBatchScheduler(
      buffer as any,
      outboxRepo as any,
      postRepo as any,
    );

    await scheduler.flushStatsToKafka();
    expect(outboxRepo.save).not.toHaveBeenCalled();
  });

  it("flushes reaction, comment, and share deltas to outbox and clears buffers", async () => {
    const buffer = {
      getAllBufferedStats: jest.fn().mockResolvedValue({
        [TargetType.POST]: {
          p1: {
            [`${StatsEventType.REACTION}:${ReactionType.LIKE}`]: "2",
            [StatsEventType.COMMENT]: "1",
            [StatsEventType.SHARE]: "3",
          },
        },
      }),
      clearMultipleBuffers: jest.fn().mockResolvedValue(undefined),
    };
    const outboxRepo = {
      create: jest.fn((v: any) => v),
      save: jest.fn().mockResolvedValue(undefined),
    };
    const postRepo = {
      find: jest.fn().mockResolvedValue([{ id: "p1", groupId: null }]),
    };
    const scheduler = new StatsBatchScheduler(
      buffer as any,
      outboxRepo as any,
      postRepo as any,
    );

    await scheduler.flushStatsToKafka();
    expect(outboxRepo.save).toHaveBeenCalledTimes(1);
    expect(buffer.clearMultipleBuffers).toHaveBeenCalledWith([
      { targetType: TargetType.POST, targetId: "p1" },
    ]);
  });

  it("throws on unknown stat key", async () => {
    const buffer = {
      getAllBufferedStats: jest.fn().mockResolvedValue({
        [TargetType.COMMENT]: {
          c1: { unknown_key: "1" },
        },
      }),
      clearMultipleBuffers: jest.fn(),
    };
    const scheduler = new StatsBatchScheduler(
      buffer as any,
      { create: jest.fn(), save: jest.fn() } as any,
      { find: jest.fn().mockResolvedValue([]) } as any,
    );

    await expect(scheduler.flushStatsToKafka()).rejects.toThrow(
      "Unknown stat key: unknown_key",
    );
  });
});
