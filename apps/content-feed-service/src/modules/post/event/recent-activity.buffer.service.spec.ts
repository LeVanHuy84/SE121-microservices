import "reflect-metadata";
import { TargetType } from "@repo/dtos";
import { RecentActivityBufferService } from "./recent-activity.buffer.service";

describe("RecentActivityBufferService", () => {
  it("adds, snapshots, and clears processing recent activities", async () => {
    const activity = {
      idempotentKey: "i1",
      actorId: "u1",
      type: "reaction" as const,
      targetType: TargetType.POST,
      targetId: "p1",
    };
    const pipeline = {
      rename: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      get: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, "OK"],
        [null, 1],
        [null, JSON.stringify(activity)],
      ]),
    };
    const redis = {
      set: jest.fn().mockResolvedValue("OK"),
      keys: jest
        .fn()
        .mockResolvedValueOnce([
          "post:recent:activity:reaction:POST:p1",
          "post:recent:activity:processing:old",
        ])
        .mockResolvedValueOnce([
          "post:recent:activity:processing:reaction:POST:p1",
        ]),
      pipeline: jest.fn().mockReturnValue(pipeline),
      del: jest.fn().mockResolvedValue(1),
    };
    const service = new RecentActivityBufferService(redis as any);

    await service.addRecentActivity(activity);
    expect(redis.set).toHaveBeenCalled();

    const snap = await service.snapshotAndGetAll();
    expect(snap["reaction:POST:p1"]).toEqual(activity);

    await service.clearProcessingSnapshot();
    expect(redis.del).toHaveBeenCalled();
  });
});
