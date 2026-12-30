import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { GroupJoinRequestController } from "./group-join-request.controller";

describe("GroupJoinRequestController", () => {
  let client: any;
  let controller: GroupJoinRequestController;

  beforeEach(() => {
    client = { send: jest.fn(() => of({ ok: true })) };
    controller = new GroupJoinRequestController(client);
  });

  it("delegates all group join request endpoints", async () => {
    expect(
      await firstValueFrom(await controller.requestToJoinGroup("g1", "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.approveJoinRequest("g1", "r1", "admin"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.rejectJoinRequest("g1", "r1", "admin"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.cancelJoinRequest("g1", "r1", "u1"),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        await controller.listRequests("g1", "admin", {} as any),
      ),
    ).toEqual({ ok: true });
  });
});
