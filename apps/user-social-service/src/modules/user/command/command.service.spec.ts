import "reflect-metadata";
import { CommandService } from "./command.service";

describe("CommandService", () => {
  it("skips creating system admin when already exists in Clerk", async () => {
    const clerk = {
      users: {
        getUserList: jest.fn().mockResolvedValue({ totalCount: 1 }),
        createUser: jest.fn(),
      },
    };
    const db = { transaction: jest.fn() };
    const service = new CommandService(db as any, clerk as any);

    await service.run();
    expect(clerk.users.createUser).not.toHaveBeenCalled();
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it("creates system admin user, profile, role, and userRole when missing", async () => {
    const clerk = {
      users: {
        getUserList: jest.fn().mockResolvedValue({ totalCount: 0 }),
        createUser: jest.fn().mockResolvedValue({ id: "sys-1" }),
      },
    };
    const tx = {
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      onConflictDoUpdate: jest.fn().mockReturnThis(),
      onConflictDoNothing: jest.fn().mockResolvedValue(undefined),
      returning: jest
        .fn()
        .mockResolvedValueOnce([{ id: "sys-1" }])
        .mockResolvedValueOnce([{ id: "role-admin" }]),
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockResolvedValue([]),
    };
    const db = { transaction: jest.fn((cb: any) => cb(tx)) };
    const service = new CommandService(db as any, clerk as any);

    await service.run();
    expect(clerk.users.createUser).toHaveBeenCalled();
    expect(tx.insert).toHaveBeenCalledTimes(4);
  });
});
