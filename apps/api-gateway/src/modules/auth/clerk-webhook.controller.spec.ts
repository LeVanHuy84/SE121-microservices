import "reflect-metadata";
import { ClerkWebhookController } from "./clerk-webhook.controller";

const mockVerify = jest.fn();
jest.mock("svix", () => ({
  Webhook: jest.fn().mockImplementation(() => ({
    verify: mockVerify,
  })),
}));

describe("ClerkWebhookController", () => {
  let webhookService: any;
  let controller: ClerkWebhookController;
  const originalSecret = process.env.CLERK_WEBHOOK_SECRET;

  beforeEach(() => {
    mockVerify.mockReset();
    webhookService = {
      handleUserCreated: jest.fn().mockResolvedValue(undefined),
      handleUserUpdated: jest.fn().mockResolvedValue(undefined),
      handleSessionEnded: jest.fn().mockResolvedValue(undefined),
      handleUserDeleted: jest.fn().mockResolvedValue(undefined),
    };
    controller = new ClerkWebhookController(webhookService);
    process.env.CLERK_WEBHOOK_SECRET = "whsec_test";
  });

  afterEach(() => {
    process.env.CLERK_WEBHOOK_SECRET = originalSecret;
  });

  it("returns success=false when CLERK_WEBHOOK_SECRET is missing", async () => {
    delete process.env.CLERK_WEBHOOK_SECRET;
    const res = await controller.handleWebhook(
      { body: {} } as any,
      "id",
      "ts",
      "sig",
    );
    expect(res).toEqual({ success: false });
  });

  it("dispatches all supported webhook event types", async () => {
    const events: Array<[string, jest.Mock]> = [
      ["user.created", webhookService.handleUserCreated],
      ["user.updated", webhookService.handleUserUpdated],
      ["session.ended", webhookService.handleSessionEnded],
      ["session.removed", webhookService.handleSessionEnded],
      ["user.deleted", webhookService.handleUserDeleted],
    ];

    for (const [type, handler] of events) {
      mockVerify.mockReturnValueOnce({ type, data: { id: "u1" } });
      const res = await controller.handleWebhook(
        { rawBody: Buffer.from("{}") } as any,
        "id",
        "ts",
        "sig",
      );
      expect(res).toEqual({ success: true });
      expect(handler).toHaveBeenCalledWith({ id: "u1" });
    }
  });

  it("returns success=true for unhandled event types and false on verify error", async () => {
    mockVerify.mockReturnValueOnce({ type: "unknown.event", data: {} });
    expect(
      await controller.handleWebhook({ body: {} } as any, "id", "ts", "sig"),
    ).toEqual({
      success: true,
    });

    mockVerify.mockImplementationOnce(() => {
      throw new Error("invalid signature");
    });
    expect(
      await controller.handleWebhook({ body: {} } as any, "id", "ts", "sig"),
    ).toEqual({
      success: false,
    });
  });
});
