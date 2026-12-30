import "reflect-metadata";
import { of } from "rxjs";
import { UserClientService } from "./user-client.service";

describe("UserClientService", () => {
  it("fetches single user from cache or RPC and caches result", async () => {
    const redis = {
      hgetall: jest
        .fn()
        .mockResolvedValueOnce({
          firstName: "An",
          lastName: "Le",
          avatarUrl: "a",
        })
        .mockResolvedValueOnce({}),
      hmset: jest.fn().mockResolvedValue("OK"),
      expire: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(),
    };
    const client = {
      send: jest.fn().mockReturnValue(
        of({
          u2: {
            id: "u2",
            firstName: "Binh",
            lastName: "Tran",
            avatarUrl: "",
          },
        }),
      ),
    };
    const service = new UserClientService(redis as any, client as any);

    expect(await service.getUserInfo("")).toBeNull();
    expect((await service.getUserInfo("u1"))?.firstName).toBe("An");
    expect((await service.getUserInfo("u2"))?.firstName).toBe("Binh");
    expect(redis.hmset).toHaveBeenCalled();
  });

  it("batches user infos from cache and RPC", async () => {
    const pipeline = {
      hgetall: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([
        [null, { firstName: "An", lastName: "Le", avatarUrl: "" }],
        [null, {}],
      ]),
    };
    const redis = {
      pipeline: jest.fn().mockReturnValue(pipeline),
      hmset: jest.fn().mockResolvedValue("OK"),
      expire: jest.fn().mockResolvedValue(1),
    };
    const client = {
      send: jest.fn().mockReturnValue(
        of({
          u2: {
            id: "u2",
            firstName: "Binh",
            lastName: "Tran",
            avatarUrl: "",
          },
        }),
      ),
    };
    const service = new UserClientService(redis as any, client as any);

    expect(await service.getUserInfos([])).toEqual({});
    const res = await service.getUserInfos(["u1", "u2"]);
    expect(res.u1.firstName).toBe("An");
    expect(res.u2.firstName).toBe("Binh");
  });
});
