import type Redis from "ioredis";
import {
  RecentActivityBufferService,
  RecentSocialActivity,
} from "./recent-activity.buffer.service";

describe("RecentActivityBufferService notification cooldown", () => {
  const activity: RecentSocialActivity = {
    type: "friendship_request",
    actorId: "sender",
    targetId: "recipient",
  };
  const cooldownKey =
    "social:notification:cooldown:friendship_request:recipient:sender";

  it("keeps the cooldown after batch acknowledgement and allows sending after expiry", async () => {
    const redis = {
      set: jest
        .fn()
        .mockResolvedValueOnce("OK")
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce("OK"),
      del: jest.fn().mockResolvedValue(1),
      eval: jest.fn(),
    };
    const buffer = new RecentActivityBufferService(redis as unknown as Redis);
    const send = jest.fn().mockResolvedValue(undefined);

    await expect(
      buffer.sendWithNotificationCooldown(activity, send),
    ).resolves.toBe(true);
    await buffer.acknowledgeProcessingActivities([
      "friendship_request:recipient:sender",
    ]);
    await buffer.clearActivity(
      activity.type,
      activity.targetId,
      activity.actorId,
    );
    await expect(
      buffer.sendWithNotificationCooldown(activity, send),
    ).resolves.toBe(false);
    await expect(
      buffer.sendWithNotificationCooldown(activity, send),
    ).resolves.toBe(true);

    expect(redis.set).toHaveBeenCalledWith(
      cooldownKey,
      expect.any(String),
      "EX",
      300,
      "NX",
    );
    expect(redis.del.mock.calls).toEqual([
      ["social:recent:activity:processing:friendship_request:recipient:sender"],
      ["social:recent:activity:friendship_request:recipient:sender"],
    ]);
    expect(redis.eval).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("releases only the failed send's claim so the batch can retry", async () => {
    const redis = {
      set: jest.fn().mockResolvedValue("OK"),
      eval: jest.fn().mockResolvedValue(1),
    };
    const buffer = new RecentActivityBufferService(redis as unknown as Redis);

    await expect(
      buffer.sendWithNotificationCooldown(
        activity,
        jest.fn().mockRejectedValue(new Error("broker down")),
      ),
    ).rejects.toThrow("broker down");

    const [, claim] = redis.set.mock.calls[0];
    expect(redis.eval).toHaveBeenCalledWith(
      expect.any(String),
      1,
      cooldownKey,
      claim,
    );
  });
});
