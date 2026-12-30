import "reflect-metadata";
import { ConsumerService } from "./group-consumer.service";

describe("Group ConsumerService", () => {
  let db: any;
  let groupLogService: any;
  let service: ConsumerService;

  beforeEach(() => {
    db = {
      select: jest.fn(() => ({
        from: jest.fn().mockReturnValue({
          where: jest
            .fn()
            .mockResolvedValue([{ userId: "admin-1" }, { userId: "author-1" }]),
        }),
      })),
      insert: jest.fn(() => ({
        values: jest.fn().mockResolvedValue(undefined),
      })),
    };
    groupLogService = {
      log: jest.fn().mockResolvedValue(undefined),
    };
    service = new ConsumerService(db, groupLogService);
  });

  it("notifies group admins except post author on handlePending", async () => {
    await service.handlePending({
      groupId: "g1",
      userId: "author-1",
      content: "Need approval please",
    } as any);
    expect(db.insert).toHaveBeenCalled();
  });

  it("skips outbox insert when no eligible admins exist", async () => {
    db.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue([{ userId: "author-1" }]),
      }),
    });
    await service.handlePending({
      groupId: "g1",
      userId: "author-1",
      content: "Only author",
    } as any);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("logs and notifies author on handleApproved and handleRejected", async () => {
    await service.handleApproved({
      groupId: "g1",
      userId: "author-1",
      actorId: "admin-1",
      content: "Great post",
    } as any);
    await service.handleRejected({
      groupId: "g1",
      userId: "author-1",
      actorId: "admin-1",
      content: "Bad post",
    } as any);
    expect(groupLogService.log).toHaveBeenCalledTimes(2);
    expect(db.insert).toHaveBeenCalledTimes(2);
  });
});
