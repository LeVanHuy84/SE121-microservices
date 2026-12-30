import "reflect-metadata";
import { GroupBatchService } from "./group-batch.service";

describe("GroupBatchService", () => {
  it("skips transaction when buffer is empty", async () => {
    const db = { transaction: jest.fn() };
    const buffer = {
      getAll: jest.fn().mockResolvedValue({}),
      clear: jest.fn(),
    };
    const service = new GroupBatchService(db as any, buffer as any);

    await service.handleMemberCountBatch();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("flushes buffered member counts to outbox and clears keys", async () => {
    const tx = {
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockResolvedValue(undefined),
    };
    const db = { transaction: jest.fn((cb: any) => cb(tx)) };
    const buffer = {
      getAll: jest.fn().mockResolvedValue({ g1: 10, g2: 20 }),
      clear: jest.fn().mockResolvedValue(undefined),
    };
    const service = new GroupBatchService(db as any, buffer as any);

    await service.handleMemberCountBatch();
    expect(tx.insert).toHaveBeenCalled();
    expect(buffer.clear).toHaveBeenCalledWith("g1");
    expect(buffer.clear).toHaveBeenCalledWith("g2");
  });
});
