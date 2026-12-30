import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { UsersController } from "./users.controller";

describe("UsersController", () => {
  let client: any;
  let clerkClient: any;
  let redis: any;
  let controller: UsersController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ id: "u1" })) };
    clerkClient = {
      users: {
        updateUserProfileImage: jest.fn().mockResolvedValue(undefined),
        getUser: jest
          .fn()
          .mockResolvedValue({ imageUrl: "https://img/new.png" }),
        updateUser: jest.fn().mockResolvedValue(undefined),
      },
    };
    redis = { del: jest.fn().mockResolvedValue(1) };
    controller = new UsersController(client, clerkClient, redis);
  });

  it("proxies create, findAll, and findOne", async () => {
    expect(
      await firstValueFrom(controller.create({ email: "a@b.com" } as any)),
    ).toEqual({ id: "u1" });
    expect(await firstValueFrom(controller.findAll())).toEqual({ id: "u1" });
    expect(await firstValueFrom(controller.findOne("u2", "u1"))).toEqual({
      id: "u1",
    });
    expect(client.send).toHaveBeenCalledWith("findOneUser", {
      userId: "u1",
      targetId: "u2",
    });
  });

  it("updates user profile with avatar upload and invalidates AI policy cache", async () => {
    const dto: any = {
      firstName: "An",
      lastName: "Nguyen",
      privacySettings: { aiPolicy: "RESTRICTED" },
    };
    const file: any = {
      buffer: Buffer.from("img"),
      originalname: "avatar.png",
      mimetype: "image/png",
    };

    const res = await controller.update("u1", { avatarUrl: [file] }, dto);
    expect(res).toEqual({ id: "u1" });
    expect(clerkClient.users.updateUserProfileImage).toHaveBeenCalled();
    expect(dto.avatarUrl).toBe("https://img/new.png");
    expect(redis.del).toHaveBeenCalledWith("user:ai_policy:u1");
    expect(clerkClient.users.updateUser).toHaveBeenCalledWith("u1", {
      firstName: "An",
      lastName: "Nguyen",
    });
  });

  it("updates user without avatar and handles redis failure gracefully", async () => {
    redis.del.mockRejectedValueOnce(new Error("redis down"));
    const res = await controller.update("u1", {}, {
      firstName: "Binh",
      privacySettings: {},
    } as any);
    expect(res).toEqual({ id: "u1" });
    expect(clerkClient.users.updateUserProfileImage).not.toHaveBeenCalled();
  });

  it("removes user and invalidates AI policy cache even if redis fails", async () => {
    redis.del.mockRejectedValueOnce(new Error("redis down"));
    const res = await controller.remove("u1");
    expect(res).toEqual({ id: "u1" });
    expect(client.send).toHaveBeenCalledWith("removeUser", "u1");
    expect(redis.del).toHaveBeenCalledWith("user:ai_policy:u1");
  });
});
