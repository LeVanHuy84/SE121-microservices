import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { GUARDS_METADATA } from "@nestjs/common/constants";
import { PolicyType } from "@repo/dtos";
import { ChatbotController } from "../chatbot/chatbot.controller";
import { PolicyGuard } from "./policy.guard";
import { PolicyService } from "./policy.service";

describe("PolicyGuard", () => {
  const status = jest.fn();
  const guard = new PolicyGuard({ status } as PolicyService);
  const disclaimer = {
    type: PolicyType.AI_CHAT,
    version: "1.0",
    acceptedAt: null,
  };

  function context(userId?: string) {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ user: userId ? { userId } : undefined }),
      }),
    } as ExecutionContext;
  }

  beforeEach(() => status.mockReset());

  it("returns only the required AI disclaimer", async () => {
    status.mockResolvedValue({
      policies: [
        { type: PolicyType.TERMS, version: "1.0", acceptedAt: null },
        disclaimer,
      ],
    });
    await expect(guard.canActivate(context("test-user"))).rejects.toMatchObject(
      {
        response: {
          statusCode: 403,
          code: "POLICY_ACCEPTANCE_REQUIRED",
          requiredPolicies: [disclaimer],
        },
      },
    );
    expect(status).toHaveBeenCalledWith("test-user");
  });

  it("allows AI use when the disclaimer has been accepted", async () => {
    status.mockResolvedValue({
      policies: [
        { type: PolicyType.TERMS, version: "1.0", acceptedAt: null },
        { ...disclaimer, acceptedAt: "2026-12-05T02:00:00.000Z" },
      ],
    });
    await expect(guard.canActivate(context("test-user"))).resolves.toBe(true);
  });

  it("rejects unauthenticated requests before checking policy status", async () => {
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(status).not.toHaveBeenCalled();
  });

  it.each([
    "respond",
    "respondStream",
    "messagesStream",
    "createConversation",
    "executeAction",
  ] as const)("checks policy before %s", (method) => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ChatbotController.prototype[method]),
    ).toContain(PolicyGuard);
  });

  it.each([
    "getHistory",
    "getConversations",
    "clearHistory",
    "deleteConversation",
  ] as const)("allows %s without looking up policy status", (method) => {
    expect(
      Reflect.getMetadata(GUARDS_METADATA, ChatbotController.prototype[method]),
    ).toBeUndefined();
  });
});
