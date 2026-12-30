import "reflect-metadata";
import * as admin from "firebase-admin";
import { NotificationDeliveryError } from "../notification/notification-delivery.error";
import { FirebaseService } from "./firebase.service";

const mockMessaging = {
  send: jest.fn(),
  sendEachForMulticast: jest.fn(),
  subscribeToTopic: jest.fn(),
  unsubscribeFromTopic: jest.fn(),
};

jest.mock("firebase-admin", () => ({
  apps: [],
  app: jest.fn(),
  initializeApp: jest.fn(() => ({
    name: "test-app",
    delete: jest.fn().mockResolvedValue(undefined),
  })),
  credential: { cert: jest.fn((c) => c) },
  messaging: jest.fn(() => mockMessaging),
}));

describe("FirebaseService", () => {
  let configService: any;
  let service: FirebaseService;

  beforeEach(() => {
    jest.clearAllMocks();
    configService = {
      get: jest.fn((key: string) => {
        if (key === "FIREBASE_PROJECT_ID") return "proj-1";
        if (key === "FIREBASE_CLIENT_EMAIL") return "bot@proj.iam";
        if (key === "FIREBASE_PRIVATE_KEY") return "line1\\nline2";
        return undefined;
      }),
    };
    service = new FirebaseService(configService);
  });

  it("throws NotificationDeliveryError when called before init", async () => {
    await expect(service.sendToDevice("tok", "T", "B")).rejects.toThrow(
      NotificationDeliveryError,
    );
  });

  it("initializes, sends single device, topic, subscribe, unsubscribe, and destroys", async () => {
    service.onModuleInit();
    mockMessaging.send.mockResolvedValue("msg-id-1");
    mockMessaging.subscribeToTopic.mockResolvedValue({});
    mockMessaging.unsubscribeFromTopic.mockResolvedValue({});

    expect(
      await service.sendToDevice(
        "tok",
        "Title",
        "Body",
        { k: "v" },
        { apnsCollapseId: "cid" },
      ),
    ).toEqual({ success: true });
    expect(await service.sendToTopic("news", "Title", "Body")).toEqual({
      success: true,
    });
    expect(await service.subscribeToTopic(["t1"], "news")).toEqual({
      success: true,
    });
    expect(await service.unsubscribeFromTopic(["t1"], "news")).toEqual({
      success: true,
    });

    await service.onModuleDestroy();
  });

  it("returns zero counts when multicast tokens array is empty", async () => {
    service.onModuleInit();
    expect(await service.sendToMultipleDevices([], "T", "B")).toEqual({
      successCount: 0,
      failureCount: 0,
      invalidTokens: [],
    });
    expect(await service.sendDataOnlyToMultipleDevices([], { a: "1" })).toEqual(
      {
        successCount: 0,
        failureCount: 0,
        invalidTokens: [],
      },
    );
  });

  it("sends multicast distinguishing success and invalid tokens", async () => {
    service.onModuleInit();
    mockMessaging.sendEachForMulticast.mockResolvedValueOnce({
      successCount: 1,
      failureCount: 1,
      responses: [
        { success: true },
        {
          success: false,
          error: { code: "messaging/registration-token-not-registered" },
        },
      ],
    });

    const res = await service.sendToMultipleDevices(
      ["valid-tok", "stale-tok"],
      "Title",
      "Body",
      { id: "1" },
      { webpushLink: "https://app.local" },
    );
    expect(res).toEqual({
      successCount: 1,
      failureCount: 1,
      invalidTokens: ["stale-tok"],
    });
  });

  it("sends data-only multicast messages", async () => {
    service.onModuleInit();
    mockMessaging.sendEachForMulticast.mockResolvedValueOnce({
      successCount: 1,
      failureCount: 0,
      responses: [{ success: true }],
    });

    const res = await service.sendDataOnlyToMultipleDevices(
      ["t1"],
      { type: "ping" },
      { apnsPriority: 10, apnsPushType: "background", contentAvailable: true },
    );
    expect(res.successCount).toBe(1);
  });

  it("wraps single send errors into NotificationDeliveryError with retryable flag", async () => {
    service.onModuleInit();
    mockMessaging.send.mockRejectedValueOnce({
      code: "messaging/internal-error",
      message: "internal",
    });

    await expect(service.sendToDevice("tok", "T", "B")).rejects.toMatchObject({
      code: "messaging/internal-error",
      retryable: true,
    });
  });
});
