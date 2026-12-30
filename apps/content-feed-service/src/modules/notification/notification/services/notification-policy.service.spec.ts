import "reflect-metadata";
import {
  NotificationCategory,
  NotificationSeverity,
  NotificationType,
} from "@repo/dtos";
import { NotificationPolicyService } from "./notification-policy.service";

describe("NotificationPolicyService", () => {
  const createService = (prefs: any, limitRes: any = { allowed: true }) => {
    const userPreferenceService = {
      getUserPreferences: jest.fn().mockResolvedValue(prefs),
      reserveNotificationSlot: jest.fn().mockResolvedValue(limitRes),
      releaseNotificationSlot: jest.fn().mockResolvedValue(undefined),
    };
    const service = new NotificationPolicyService(userPreferenceService as any);
    return { service, userPreferenceService };
  };

  it("suppresses non-exempt notifications during DND and exempts critical/wellness", async () => {
    const { service } = createService({
      settings: {
        doNotDisturb: { enabled: true, from: "00:00", to: "23:59" },
      },
      limits: {},
    });

    const blocked = await service.evaluatePolicy("u1", "chat_message");
    expect(blocked).toEqual({
      allowed: false,
      suppressed: true,
      reason: "DND",
    });

    const exempt = await service.evaluatePolicy(
      "u1",
      NotificationType.PROACTIVE_INTERVENTION,
      NotificationCategory.WELLNESS,
      NotificationSeverity.CRITICAL,
    );
    expect(exempt).toEqual({ allowed: true });
  });

  it("respects individual push preferences", async () => {
    const { service } = createService({
      settings: {
        pushMessages: false,
        pushGroupMessages: false,
        pushFriendRequests: false,
        pushMentions: false,
      },
      limits: {},
    });

    expect(await service.checkPreferencesOnly("u1", "chat_message")).toEqual({
      allowed: false,
      reason: "PREF_PUSH_MESSAGES",
    });
    expect(await service.checkPreferencesOnly("u1", "group_message")).toEqual({
      allowed: false,
      reason: "PREF_PUSH_GROUP_MESSAGES",
    });
    expect(
      await service.checkPreferencesOnly(
        "u1",
        NotificationType.FRIENDSHIP_REQUEST,
      ),
    ).toEqual({
      allowed: false,
      reason: "PREF_FRIEND_REQUESTS",
    });
    expect(await service.checkPreferencesOnly("u1", "post_mention")).toEqual({
      allowed: false,
      reason: "PREF_MENTIONS",
    });
  });

  it("returns rate limit rejection and releases slot", async () => {
    const { service, userPreferenceService } = createService(
      { settings: {}, limits: { daily: 10 } },
      { allowed: false, reason: "DAILY_LIMIT", dailyCount: 10, burstCount: 1 },
    );

    const res = await service.evaluatePolicy("u1", "comment");
    expect(res).toEqual({
      allowed: false,
      reason: "DAILY_LIMIT",
      dailyCount: 10,
      burstCount: 1,
    });

    await service.releaseSlot("u1", "comment");
    expect(userPreferenceService.releaseNotificationSlot).toHaveBeenCalledWith(
      "u1",
      "comment",
      { daily: 10 },
    );
  });
});
