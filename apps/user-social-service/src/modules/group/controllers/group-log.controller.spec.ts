import "reflect-metadata";
import { GroupLogController } from "./group-log.controller";

describe("GroupLogController", () => {
  it("delegates getGroupLogs", async () => {
    const svc = { getLogsByGroupId: jest.fn().mockResolvedValue({ data: [] }) };
    const controller = new GroupLogController(svc as any);

    await controller.getGroupLogs({
      groupId: "g1",
      filter: {} as any,
      userId: "u1",
    });
    expect(svc.getLogsByGroupId).toHaveBeenCalledWith("g1", {});
  });
});
