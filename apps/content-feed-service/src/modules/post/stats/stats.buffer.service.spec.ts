import "reflect-metadata";
import { StatsEventType, TargetType } from "@repo/dtos";
import { StatsBufferService } from "./stats.buffer.service";

describe("StatsBufferService", () => {
  it("updates single/multiple stats, reads all buffered stats, and clears buffers", async () => {
    const pipeline = {
      hincrby: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      del: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = {
      pipeline: jest.fn().mockReturnValue(pipeline),
      ttl: jest.fn().mockResolvedValue(-1),
      keys: jest
        .fn()
        .mockResolvedValue(["stats:buffer:POST:p1", "stats:buffer:UNKNOWN:x"]),
      hgetall: jest.fn().mockResolvedValue({ comment: "2" }),
      del: jest.fn().mockResolvedValue(1),
    };
    const service = new StatsBufferService(redis as any);

    await service.updateStat(
      TargetType.POST,
      "p1",
      StatsEventType.REACTION,
      1,
      "LIKE",
    );
    await service.updateMultipleStats(TargetType.POST, "p1", [
      { type: StatsEventType.COMMENT, delta: 2 },
    ]);
    expect(pipeline.hincrby).toHaveBeenCalledTimes(2);
    expect(pipeline.expire).toHaveBeenCalledTimes(2);

    const all = await service.getAllBufferedStats();
    expect(all[TargetType.POST].p1).toEqual({ comment: 2 });

    await service.clearBuffer(TargetType.POST, "p1");
    await service.clearMultipleBuffers([
      { targetType: TargetType.POST, targetId: "p1" },
    ]);
    expect(redis.del).toHaveBeenCalled();
  });
});
