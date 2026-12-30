import "reflect-metadata";
import { BadRequestException } from "@nestjs/common";
import { EventEmitter } from "events";
import { of, throwError } from "rxjs";
import { ChatbotController } from "./chatbot.controller";

describe("ChatbotController", () => {
  let chatbotService: any;
  let controller: ChatbotController;

  const makeRes = () => {
    const res: any = new EventEmitter();
    res.setHeader = jest.fn();
    res.flushHeaders = jest.fn();
    res.write = jest.fn();
    res.end = jest.fn();
    return res;
  };

  beforeEach(() => {
    chatbotService = {
      respond: jest.fn().mockResolvedValue({ reply: "hi" }),
      respondStream: jest.fn(),
      getHistory: jest.fn().mockResolvedValue([]),
      getConversations: jest.fn().mockResolvedValue([]),
      createConversation: jest.fn().mockResolvedValue({ id: "c1" }),
      deleteConversation: jest.fn().mockResolvedValue({ ok: true }),
      clearHistory: jest.fn().mockResolvedValue({ ok: true }),
      recordActionClick: jest.fn().mockResolvedValue({ ok: true }),
      executeAction: jest.fn().mockResolvedValue({ ok: true }),
    };
    controller = new ChatbotController(chatbotService);
  });

  it("delegates REST endpoints and validates page_size", async () => {
    expect(
      await controller.respond("u1", { message: "hi" } as any, "Bearer t"),
    ).toEqual({ reply: "hi" });
    expect(
      await controller.getHistory("u1", "20", undefined, undefined, "c1"),
    ).toEqual([]);
    expect(() => controller.getHistory("u1", "-1")).toThrow(
      BadRequestException,
    );
    expect(() => controller.getHistory("u1", "abc")).toThrow(
      BadRequestException,
    );
    expect(await controller.getConversations("u1", "10")).toEqual([]);
    expect(await controller.createConversation("u1", { title: "New" })).toEqual(
      { id: "c1" },
    );
    expect(await controller.deleteConversation("u1", "c1")).toEqual({
      ok: true,
    });
    expect(await controller.clearHistory("u1")).toEqual({ ok: true });
    expect(
      await controller.recordActionClick("u1", {
        actionId: "a1",
        destinationId: "d1",
      }),
    ).toEqual({ ok: true });
    expect(
      await controller.executeAction("u1", "Bearer t", {
        actionId: "a1",
      } as any),
    ).toEqual({ ok: true });
  });

  it("streams SSE events and handles stream completion", async () => {
    chatbotService.respondStream.mockReturnValueOnce(
      of({ type: "delta", data: { text: "hello" } }),
    );
    const res = makeRes();
    await controller.respondStream(
      "u1",
      { message: "hi" } as any,
      res,
      "Bearer t",
    );

    expect(res.setHeader).toHaveBeenCalledWith(
      "Content-Type",
      "text/event-stream",
    );
    expect(res.flushHeaders).toHaveBeenCalled();
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining("event: delta"),
    );
    expect(res.end).toHaveBeenCalled();
  });

  it("handles messagesStream validation, invalid surface JSON, and stream error", async () => {
    const res = makeRes();
    await expect(
      controller.messagesStream("u1", "", undefined, undefined, undefined, res),
    ).rejects.toThrow(BadRequestException);

    chatbotService.respondStream.mockReturnValueOnce(
      throwError(() => new Error("stream boom")),
    );
    await controller.messagesStream(
      "u1",
      "hello",
      "cid",
      "{bad-json",
      "conv-1",
      res,
    );
    expect(res.write).toHaveBeenCalledWith(
      expect.stringContaining("event: error"),
    );
    expect(res.end).toHaveBeenCalled();
  });
});
