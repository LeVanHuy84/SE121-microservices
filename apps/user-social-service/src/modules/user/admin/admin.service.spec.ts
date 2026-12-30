import "reflect-metadata";
import { RpcException } from "@nestjs/microservices";
import { SystemRole } from "@repo/dtos";
import { USER_STATUS } from "src/constants";
import { AdminService } from "./admin.service";

describe("AdminService", () => {
  let db: any;
  let tx: any;
  let outboxService: any;
  let clerkClient: any;
  let service: AdminService;

  const makeSelectChain = (result: any) => ({
    from: jest.fn().mockReturnThis(),
    innerJoin: jest.fn().mockReturnThis(),
    leftJoin: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    then: (resolve: any, reject: any) =>
      Promise.resolve(result).then(resolve, reject),
  });

  beforeEach(() => {
    tx = {
      select: jest.fn(() => makeSelectChain([{ id: "role-1", name: "admin" }])),
      insert: jest.fn(() => ({
        values: jest.fn().mockReturnValue({
          returning: jest
            .fn()
            .mockResolvedValue([{ id: "u-new", email: "new@example.com" }]),
        }),
      })),
      update: jest.fn(() => ({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue({ rowCount: 1 }),
        }),
      })),
      delete: jest.fn(() => ({
        where: jest.fn().mockResolvedValue({ rowCount: 1 }),
      })),
    };
    db = {
      select: jest.fn(),
      transaction: jest.fn((cb: any) => cb(tx)),
    };
    outboxService = {
      createLoggingOutboxEvent: jest.fn().mockResolvedValue(undefined),
      createUserOutboxEvent: jest.fn().mockResolvedValue(undefined),
    };
    clerkClient = {
      users: {
        createUser: jest.fn().mockResolvedValue({ id: "u-new" }),
        deleteUser: jest.fn().mockResolvedValue(undefined),
        getUser: jest.fn().mockResolvedValue({ publicMetadata: {} }),
        updateUserMetadata: jest.fn().mockResolvedValue(undefined),
        banUser: jest.fn().mockResolvedValue(undefined),
        unbanUser: jest.fn().mockResolvedValue(undefined),
      },
    };
    service = new AdminService(db, outboxService, clerkClient);
  });

  it("creates system user and logs outbox event", async () => {
    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "actor-1", firstName: "Root", lastName: "Admin", role: "admin" },
      ]),
    );
    const res = await service.createSystemUser(
      {
        email: "new@example.com",
        firstName: "Mod",
        lastName: "User",
        password: "pw",
        role: SystemRole.MODERATOR,
      } as any,
      "actor-1",
    );
    expect(clerkClient.users.createUser).toHaveBeenCalled();
    expect(outboxService.createLoggingOutboxEvent).toHaveBeenCalled();
    expect(res).toBeDefined();
  });

  it("compensates by deleting Clerk user if DB fails during createSystemUser", async () => {
    db.select.mockReturnValueOnce({
      from: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      then: (_r: any, rej: any) =>
        Promise.reject(new Error("DB fail")).then(_r, rej),
    });
    await expect(
      service.createSystemUser(
        { email: "a@b.com", role: SystemRole.ADMIN } as any,
        "actor-1",
      ),
    ).rejects.toThrow("DB fail");
    expect(clerkClient.users.deleteUser).toHaveBeenCalledWith("u-new");
  });

  it("updates system user role and rejects system admin", async () => {
    clerkClient.users.getUser.mockResolvedValueOnce({
      publicMetadata: { isSystemAdmin: true },
    });
    await expect(
      service.updateSystemUserRole("u1", SystemRole.MODERATOR, "actor-1"),
    ).rejects.toThrow(RpcException);

    clerkClient.users.getUser.mockResolvedValueOnce({ publicMetadata: {} });
    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "actor-1", firstName: "A", lastName: "B" },
        { id: "u1", firstName: "C", lastName: "D" },
      ]),
    );
    expect(
      await service.updateSystemUserRole("u1", SystemRole.MODERATOR, "actor-1"),
    ).toBe(true);
    expect(clerkClient.users.updateUserMetadata).toHaveBeenCalledWith("u1", {
      publicMetadata: { role: SystemRole.MODERATOR },
    });
  });

  it("lists system users with filters", async () => {
    db.select
      .mockReturnValueOnce(makeSelectChain([{ total: 1 }]))
      .mockReturnValueOnce(
        makeSelectChain([{ id: "u1", email: "admin@example.com" }]),
      );

    const res = await service.getSystemUsers({
      query: "admin",
      role: SystemRole.ADMIN,
      status: USER_STATUS.ACTIVE,
      page: 1,
      limit: 10,
    } as any);
    expect(res.total).toBe(1);
    expect(res.totalPages).toBe(1);
  });

  it("bans and unbans user with saga compensation and validation", async () => {
    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "u1", role: "admin", status: USER_STATUS.ACTIVE },
        { id: "actor-1", role: "admin", firstName: "A", lastName: "B" },
      ]),
    );
    await expect(service.banUser("u1", "actor-1")).rejects.toThrow(
      RpcException,
    );

    db.select.mockReturnValueOnce(
      makeSelectChain([
        {
          id: "u1",
          role: "user",
          status: USER_STATUS.ACTIVE,
          firstName: "U",
          lastName: "1",
        },
        { id: "actor-1", role: "admin", firstName: "A", lastName: "B" },
      ]),
    );
    expect(await service.banUser("u1", "actor-1")).toBe(true);
    expect(clerkClient.users.banUser).toHaveBeenCalledWith("u1");

    db.select.mockReturnValueOnce(
      makeSelectChain([
        { id: "u1", role: "user", status: USER_STATUS.ACTIVE },
        { id: "actor-1", role: "admin" },
      ]),
    );
    await expect(service.unbanUser("u1", "actor-1")).rejects.toThrow(
      RpcException,
    );

    db.select.mockReturnValueOnce(
      makeSelectChain([
        {
          id: "u1",
          role: "user",
          status: USER_STATUS.BANNED,
          email: "u1@example.com",
          firstName: "U",
          lastName: "1",
        },
        { id: "actor-1", role: "admin", firstName: "A", lastName: "B" },
      ]),
    );
    expect(await service.unbanUser("u1", "actor-1")).toBe(true);
    expect(clerkClient.users.unbanUser).toHaveBeenCalledWith("u1");
  });

  it("returns active users dashboard metric", async () => {
    db.select.mockReturnValueOnce(makeSelectChain([{ count: "42" }]));
    const res = await service.getDashboard({});
    expect(res).toEqual({ activeUsers: 42 });
  });
});
