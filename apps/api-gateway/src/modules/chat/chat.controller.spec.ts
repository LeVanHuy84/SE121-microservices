import "reflect-metadata";
import { ForbiddenException } from "@nestjs/common";
import { of, firstValueFrom } from "rxjs";
import { ChatController } from "./chat.controller";

describe("ChatController", () => {
  let chatClient: any;
  let userSocialClient: any;
  let controller: ChatController;

  beforeEach(() => {
    chatClient = { send: jest.fn(() => of({ ok: true })) };
    userSocialClient = { send: jest.fn() };
    controller = new ChatController(chatClient, userSocialClient);
  });

  it("proxies conversation, message, and call endpoints to chatClient", async () => {
    expect(
      await firstValueFrom(controller.getConversations("u1", {} as any)),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.getConversation("u1", "c1")),
    ).toEqual({ ok: true });
    expect(await controller.hideConversation("u1", "c1")).toEqual({ ok: true });
    expect(await controller.unhideConversation("u1", "c1")).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.leaveConversation("u1", "c1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(controller.deleteConversation("u1", "c1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.markConversationAsRead("u1", "c1", { lastMessageId: "m1" }),
      ),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.getMessageById("m1", "u1"))).toEqual(
      { ok: true },
    );
    expect(
      await firstValueFrom(controller.getMessages("c1", {} as any, "u1")),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.sendMessage("u1", { conversationId: "c1" } as any),
      ),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.deleteMessage("u1", "m1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(controller.getCallById("u1", "call-1")),
    ).toEqual({ ok: true });
    expect(await controller.createCall("u1", {} as any)).toEqual({ ok: true });
    expect(await firstValueFrom(controller.acceptCall("u1", "call-1"))).toEqual(
      { ok: true },
    );
    expect(
      await firstValueFrom(
        controller.rejectCall("u1", "call-1", { reason: "busy" }),
      ),
    ).toEqual({ ok: true });
    expect(
      await firstValueFrom(
        controller.endCall("u1", "call-1", { reason: "done" }),
      ),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.joinCall("u1", "call-1"))).toEqual({
      ok: true,
    });
    expect(await firstValueFrom(controller.leaveCall("u1", "call-1"))).toEqual({
      ok: true,
    });
    expect(
      await firstValueFrom(
        controller.kickCallParticipant("u1", "call-1", { targetUserId: "u2" }),
      ),
    ).toEqual({ ok: true });
    expect(await firstValueFrom(controller.issueUserMediaToken("u1"))).toEqual({
      ok: true,
    });
  });

  it("blocks createConversation when target only accepts messages from friends", async () => {
    userSocialClient.send
      .mockReturnValueOnce(
        of([
          {
            id: "u2",
            firstName: "B",
            lastName: "User",
            privacySettings: { messagePrivacy: "FRIENDS" },
          },
        ]),
      )
      .mockReturnValueOnce(of({ status: "NONE" }));

    await expect(
      controller.createConversation("u1", {
        participants: ["u1", "u2"],
      } as any),
    ).rejects.toThrow(ForbiddenException);
  });

  it("allows createConversation and updateConversation when privacy permits", async () => {
    userSocialClient.send
      .mockReturnValueOnce(
        of([{ id: "u2", privacySettings: { messagePrivacy: "EVERYONE" } }]),
      )
      .mockReturnValueOnce(
        of([
          {
            id: "u2",
            firstName: "B",
            lastName: "User",
            privacySettings: { messagePrivacy: "FRIENDS" },
          },
        ]),
      )
      .mockReturnValueOnce(of({ status: "FRIEND" }));

    expect(
      await controller.createConversation("u1", {
        participants: ["u1", "u2"],
      } as any),
    ).toEqual({ ok: true });
    expect(
      await controller.updateConversation("u1", "c1", {
        participantsToAdd: ["u2"],
      } as any),
    ).toEqual({ ok: true });
  });
});
