import { PresenceTrackerService } from "./presence-tracker.service";

describe("PresenceTrackerService", () => {
  let redis: any;
  let sub: any;
  let pipeline: any;
  let service: PresenceTrackerService;

  beforeEach(() => {
    pipeline = {
      hgetall: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    sub = {
      subscribe: jest.fn().mockResolvedValue(undefined),
      on: jest.fn(),
      removeAllListeners: jest.fn(),
      disconnect: jest.fn(),
    };
    redis = {
      duplicate: jest.fn(() => sub),
      publish: jest.fn().mockResolvedValue(1),
      pipeline: jest.fn(() => pipeline),
    };
    service = new PresenceTrackerService(redis);
  });

  it("subscribes to presence:updates on init and emits updates to room", async () => {
    const emit = jest.fn();
    const to = jest.fn().mockReturnValue({ emit });
    service.setServer({ to } as any);

    await service.onModuleInit();
    expect(sub.subscribe).toHaveBeenCalledWith("presence:updates");

    const handler = sub.on.mock.calls[0][1];
    handler(
      "presence:updates",
      JSON.stringify({
        type: "PRESENCE_UPDATE",
        userId: "u1",
        status: "online",
        lastSeen: 12345,
      }),
    );
    expect(to).toHaveBeenCalledWith("presence:u1");
    expect(emit).toHaveBeenCalledWith("presence.update", {
      userId: "u1",
      status: "online",
      lastSeen: 12345,
    });

    // Ignores unrelated channel, invalid JSON, or wrong event type
    handler("other", "{}");
    handler("presence:updates", "{invalid");
    handler("presence:updates", JSON.stringify({ type: "OTHER" }));
    expect(emit).toHaveBeenCalledTimes(1);

    await service.onModuleDestroy();
    expect(sub.removeAllListeners).toHaveBeenCalled();
    expect(sub.disconnect).toHaveBeenCalled();
  });

  it("publishes DISCONNECT event when user is attached", async () => {
    await service.handleDisconnect({ id: "sock-1", user: undefined } as any);
    expect(redis.publish).not.toHaveBeenCalled();

    await service.handleDisconnect({ id: "sock-1", user: { id: "u1" } } as any);
    expect(redis.publish).toHaveBeenCalledWith(
      "presence:events",
      expect.stringContaining('"type":"DISCONNECT"'),
    );
  });

  it("throttles heartbeat events within min interval", async () => {
    const client: any = { id: "sock-1", user: { id: "u1" }, data: {} };
    const refresh = jest.fn().mockResolvedValue(undefined);

    await service.handleHeartbeat(client, refresh);
    await service.handleHeartbeat(client, refresh);

    expect(redis.publish).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("subscribes and unsubscribes presence rooms and sends snapshot", async () => {
    const client: any = {
      id: "sock-1",
      join: jest.fn(),
      leave: jest.fn(),
      emit: jest.fn(),
    };
    pipeline.exec.mockResolvedValueOnce([
      [null, { status: "online", lastSeen: "1000", lastServerId: "gw-1" }],
      [null, {}],
    ]);

    await service.handleSubscribe(client, ["u1", "u2", "u1", ""]);
    expect(client.join).toHaveBeenCalledTimes(2);
    expect(client.emit).toHaveBeenCalledWith("presence.snapshot", {
      u1: { status: "online", lastSeen: 1000, serverId: "gw-1" },
      u2: { status: "offline", lastSeen: null },
    });

    service.handleUnsubscribe(client, ["u1", "u2", "u1"]);
    expect(client.leave).toHaveBeenCalledTimes(2);
  });
});
