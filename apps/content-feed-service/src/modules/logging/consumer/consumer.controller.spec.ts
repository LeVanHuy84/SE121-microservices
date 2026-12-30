import "reflect-metadata";
jest.mock("../mongo/schema/audit-log.schema", () => ({
  AuditLog: class AuditLog {},
}));
jest.mock("../mongo/schema/user-activity.schema", () => ({
  UserActivityLog: class UserActivityLog {},
}));
import { ConsumerController } from "./consumer.controller";

describe("Logging ConsumerController", () => {
  it("handles LOGGING and USER_ACTIVITY_LOG Kafka events", async () => {
    const consumerService = {
      createAuditLog: jest.fn().mockResolvedValue(undefined),
      createUserActivity: jest.fn().mockResolvedValue(undefined),
    };
    const consumerHelper = {
      handle: jest.fn(async ({ handler }: any) => handler({})),
    };
    const controller = new ConsumerController(
      consumerService as any,
      consumerHelper as any,
    );
    const ctx = {
      getTopic: () => "logging-events",
      getPartition: () => 0,
      getMessage: () => ({ key: Buffer.from("k1"), offset: "1" }),
    } as any;

    await controller.handleLoggingEvents(
      { type: "AUDIT", payload: { targetId: "t1" } } as any,
      ctx,
    );
    await controller.handleUserActivityEvents(
      { type: "ACTIVITY", payload: { targetId: "t2" } } as any,
      ctx,
    );

    expect(consumerService.createAuditLog).toHaveBeenCalledWith(
      "AUDIT",
      { targetId: "t1" },
      {},
    );
    expect(consumerService.createUserActivity).toHaveBeenCalledWith(
      { targetId: "t2" },
      {},
    );
  });
});
