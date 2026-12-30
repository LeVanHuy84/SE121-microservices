import "reflect-metadata";
import {
  AppealStatus,
  FinalDecision,
  ModerationAction,
  ModerationLabel,
  SystemRole,
  TargetType,
  TrustLevel,
} from "@repo/dtos";
import { RpcException } from "@nestjs/microservices";
import { ModerationService } from "./moderation.service";

describe("ModerationService", () => {
  let contentModerationRepo: any;
  let postRepo: any;
  let commentRepo: any;
  let shareRepo: any;
  let logService: any;
  let service: ModerationService;

  beforeEach(() => {
    contentModerationRepo = {
      findAndCount: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };
    postRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    commentRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    shareRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    logService = {
      logAdminFinalDecision: jest.fn().mockResolvedValue(undefined),
    };
    service = new ModerationService(
      contentModerationRepo,
      postRepo,
      commentRepo,
      shareRepo,
      logService,
    );
  });

  it("returns my moderation records with target previews for post, comment, and share", async () => {
    contentModerationRepo.findAndCount.mockResolvedValue([
      [
        {
          id: "m1",
          userId: "u1",
          targetId: "p1",
          targetType: TargetType.POST,
          action: ModerationAction.HARD_BLOCK,
          createdAt: new Date(),
        },
        {
          id: "m2",
          userId: "u1",
          targetId: "c1",
          targetType: TargetType.COMMENT,
          action: ModerationAction.ALLOW_WITH_WARNING,
          createdAt: new Date(),
        },
        {
          id: "m3",
          userId: "u1",
          targetId: "s1",
          targetType: TargetType.SHARE,
          action: ModerationAction.ALLOW,
          createdAt: new Date(),
        },
      ],
      3,
    ]);
    postRepo.find.mockResolvedValue([
      { id: "p1", content: "post text", media: ["img.png"] },
    ]);
    commentRepo.find.mockResolvedValue([
      { id: "c1", content: "comment text", media: "c.png" },
    ]);
    shareRepo.find.mockResolvedValue([{ id: "s1", content: "share text" }]);

    const page = await service.getMyModerationRecords("u1", {
      targetType: TargetType.POST,
      action: ModerationAction.HARD_BLOCK,
      page: 1,
      limit: 10,
    } as any);

    expect(page.data).toHaveLength(3);
    expect(page.data[0].targetPreview?.content).toBe("post text");
    expect(page.data[1].targetPreview?.imageUrl).toBe("c.png");
    expect(page.data[2].targetPreview?.content).toBe("share text");
  });

  it("handles moderation record detail access checks and not found", async () => {
    contentModerationRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.getModerationRecordDetail("missing", "u1"),
    ).rejects.toThrow(RpcException);

    contentModerationRepo.findOne.mockResolvedValueOnce({
      id: "m1",
      userId: "owner",
      targetId: "p1",
      targetType: TargetType.POST,
      appeals: [],
    });
    await expect(
      service.getModerationRecordDetail("m1", "other", SystemRole.USER),
    ).rejects.toThrow(RpcException);

    contentModerationRepo.findOne.mockResolvedValueOnce({
      id: "m1",
      userId: "owner",
      targetId: "p1",
      targetType: TargetType.POST,
      appeals: [],
    });
    postRepo.findOne.mockResolvedValueOnce({ id: "p1", content: "hello" });
    const detail = await service.getModerationRecordDetail(
      "m1",
      "admin",
      SystemRole.ADMIN,
    );
    expect(detail.moderation.id).toBe("m1");
    expect(detail.target).toBeTruthy();
  });

  it("filters admin moderation records across AUTO/MANUAL/date filters", async () => {
    const qb: any = {
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([
        [
          {
            id: "m1",
            targetId: "p1",
            targetType: TargetType.POST,
            action: ModerationAction.HARD_BLOCK,
            createdAt: new Date(),
          },
        ],
        1,
      ]),
    };
    contentModerationRepo.createQueryBuilder.mockReturnValue(qb);
    postRepo.find.mockResolvedValue([
      { id: "p1", content: "flagged", media: [] },
    ]);

    const page = await service.getModerationRecordsByAdmin({
      targetType: TargetType.POST,
      action: ModerationAction.HARD_BLOCK,
      finalDecision: "AUTO",
      fromDate: "2026-01-01",
      toDate: "2026-12-31",
      page: 1,
      limit: 10,
    } as any);

    expect(page.data).toHaveLength(1);
    expect(qb.andWhere).toHaveBeenCalledWith("cm.final_decision IS NULL");
  });

  it("applies final decision for approved and rejected appeals", async () => {
    contentModerationRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.applyFinalDecision("missing", AppealStatus.APPROVED),
    ).rejects.toThrow(RpcException);

    contentModerationRepo.findOne
      .mockResolvedValueOnce({
        id: "m1",
        targetId: "p1",
        targetType: TargetType.POST,
      })
      .mockResolvedValueOnce({
        id: "m1",
        targetId: "p1",
        targetType: TargetType.POST,
        finalDecision: FinalDecision.NO_VIOLATION,
      });
    const res = await service.applyFinalDecision(
      "m1",
      AppealStatus.APPROVED,
      false,
      "mod-1",
    );
    expect(postRepo.update).toHaveBeenCalledWith("p1", { isDeleted: false });
    expect(logService.logAdminFinalDecision).toHaveBeenCalledWith(
      "mod-1",
      "m1",
      AppealStatus.APPROVED,
    );
    expect(res.finalDecision).toBe(FinalDecision.NO_VIOLATION);

    contentModerationRepo.findOne
      .mockResolvedValueOnce({
        id: "m2",
        targetId: "c1",
        targetType: TargetType.COMMENT,
      })
      .mockResolvedValueOnce({
        id: "m2",
        targetId: "c1",
        targetType: TargetType.COMMENT,
        finalDecision: FinalDecision.VIOLATION,
      });
    await service.applyFinalDecision(
      "m2",
      AppealStatus.REJECTED,
      true,
      "mod-1",
    );
    expect(commentRepo.update).toHaveBeenCalledWith("c1", { isDeleted: true });
  });

  it("fetches target content for post, comment, share, and unknown type", async () => {
    postRepo.findOne.mockResolvedValueOnce({ id: "p1" });
    commentRepo.findOne.mockResolvedValueOnce({ id: "c1" });
    shareRepo.findOne.mockResolvedValueOnce({ id: "s1" });

    expect(await service.getTargetContent("p1", TargetType.POST)).toBeTruthy();
    expect(
      await service.getTargetContent("c1", TargetType.COMMENT),
    ).toBeTruthy();
    expect(await service.getTargetContent("s1", TargetType.SHARE)).toBeTruthy();
    expect(await service.getTargetContent("x", "UNKNOWN" as any)).toBeNull();
  });

  it("computes user trust stats batch scores and levels", async () => {
    expect(await service.getUserTrustStatsBatch([])).toEqual({});

    const now = new Date();
    const qb: any = {
      select: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([
        {
          userId: "u1",
          action: ModerationAction.HARD_BLOCK,
          label: ModerationLabel.GRAPHIC_VIOLENCE,
          createdAt: now,
        },
        {
          userId: "u1",
          action: ModerationAction.HARD_BLOCK,
          label: ModerationLabel.HATE_SPEECH,
          createdAt: now,
        },
        {
          userId: "u1",
          action: ModerationAction.ALLOW_WITH_WARNING,
          label: ModerationLabel.HATE_SPEECH,
          createdAt: now,
        },
        {
          userId: "u2",
          action: ModerationAction.ALLOW_WITH_WARNING,
          createdAt: now,
        },
      ]),
    };
    contentModerationRepo.createQueryBuilder.mockReturnValue(qb);

    const stats = await service.getUserTrustStatsBatch(["u1", "u2"]);
    expect(stats.u1.trustScore).toBe(52); // 100 - 30 - 15 - 3
    expect(stats.u1.trustLevel).toBe(TrustLevel.WARNING);
    expect(stats.u2.trustScore).toBe(97);
    expect(stats.u2.trustLevel).toBe(TrustLevel.GOOD);
  });
});
