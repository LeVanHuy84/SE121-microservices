import "reflect-metadata";
import { GroupJoinRequestController } from "./group-request.controller";

describe("GroupJoinRequestController", () => {
  it("delegates all join request TCP patterns", async () => {
    const reqSvc = {
      requestToJoin: jest.fn().mockResolvedValue(true),
      approveRequest: jest.fn().mockResolvedValue(true),
      rejectRequest: jest.fn().mockResolvedValue(true),
      cancelRequest: jest.fn().mockResolvedValue(true),
    };
    const querySvc = {
      filterRequests: jest.fn().mockResolvedValue({ data: [] }),
    };
    const controller = new GroupJoinRequestController(
      reqSvc as any,
      querySvc as any,
    );

    await controller.requestToJoin({ groupId: "g1", userId: "u1" });
    await controller.approveRequest({ requestId: "r1", userId: "a1" });
    await controller.rejectRequest({ requestId: "r1", userId: "a1" });
    await controller.cancelRequest({ requestId: "r1", userId: "u1" });
    await controller.filterRequests({
      groupId: "g1",
      userId: "a1",
      filter: {} as any,
    });

    expect(reqSvc.requestToJoin).toHaveBeenCalledWith("g1", "u1");
    expect(querySvc.filterRequests).toHaveBeenCalledWith("g1", {});
  });
});
