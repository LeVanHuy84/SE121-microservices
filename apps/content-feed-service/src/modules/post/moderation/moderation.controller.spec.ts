import "reflect-metadata";
import { AppealStatus, TargetType } from "@repo/dtos";
import { ModerationController } from "./moderation.controller";

describe("ModerationController", () => {
  it("delegates all moderation and appeal TCP patterns", async () => {
    const moderationService = {
      getMyModerationRecords: jest.fn().mockResolvedValue({}),
      getModerationRecordDetail: jest.fn().mockResolvedValue({}),
      getModerationRecordsByAdmin: jest.fn().mockResolvedValue({}),
      getUserTrustStatsBatch: jest.fn().mockResolvedValue({}),
      applyFinalDecision: jest.fn().mockResolvedValue(true),
      getTargetContent: jest.fn().mockResolvedValue(null),
    };
    const appealService = {
      createAppeal: jest.fn().mockResolvedValue({}),
      adminReviewAppeal: jest.fn().mockResolvedValue({}),
      getListAppeal: jest.fn().mockResolvedValue({}),
    };
    const controller = new ModerationController(
      moderationService as any,
      appealService as any,
    );

    await controller.getMyModerationRecords({ userId: "u1", query: {} as any });
    await controller.getModerationRecordDetail({ id: "m1", userId: "u1" });
    await controller.getModerationRecordByAdmin({} as any);
    await controller.getUserTrustStatsBatch(["u1"]);
    await controller.createAppeal({ userId: "u1", createAppealDTO: {} as any });
    await controller.adminReviewAppeal({
      userId: "a1",
      appealId: "ap1",
      reviewResult: {} as any,
    });
    await controller.getListAppeal({} as any);
    await controller.applyFinalDecision({
      adminId: "a1",
      moderationId: "m1",
      status: AppealStatus.APPROVED,
    });
    await controller.getTargetContent({
      targetId: "p1",
      targetType: TargetType.POST,
    });

    expect(moderationService.applyFinalDecision).toHaveBeenCalledWith(
      "m1",
      AppealStatus.APPROVED,
      false,
      "a1",
    );
    expect(appealService.createAppeal).toHaveBeenCalled();
  });
});
