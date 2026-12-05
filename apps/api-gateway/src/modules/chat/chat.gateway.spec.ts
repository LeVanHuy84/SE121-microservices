import { of, throwError } from "rxjs";
import { ChatGateway } from "./chat.gateway";

describe("ChatGateway", () => {
  const pipeline = {
    set: jest.fn().mockReturnThis(),
    sadd: jest.fn().mockReturnThis(),
    expire: jest.fn().mockReturnThis(),
    del: jest.fn().mockReturnThis(),
    srem: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([]),
  };

  const redis = {
    duplicate: jest.fn(),
    publish: jest.fn().mockResolvedValue(1),
    pipeline: jest.fn(() => pipeline),
    get: jest.fn(),
  };

  const chatClient = {
    send: jest.fn(),
  };

  const presenceTracker = {
    setServer: jest.fn(),
    handleHeartbeat: jest.fn(),
    handleDisconnect: jest.fn(),
  };

  const createGateway = () => {
    const gateway = new ChatGateway(
      redis as any,
      chatClient as any,
      presenceTracker as any,
    );
    return gateway;
  };

  const createClient = () =>
    ({
      id: "socket-1",
      user: { id: "user-1" },
      data: {},
      join: jest.fn(),
      leave: jest.fn(),
      emit: jest.fn(),
    }) as any;

  beforeEach(() => {
    jest.clearAllMocks();
    redis.pipeline.mockReturnValue(pipeline);
    pipeline.set.mockReturnThis();
    pipeline.sadd.mockReturnThis();
    pipeline.expire.mockReturnThis();
    pipeline.del.mockReturnThis();
    pipeline.srem.mockReturnThis();
    pipeline.exec.mockResolvedValue([]);
  });

  it("joins a conversation only after access verification succeeds", async () => {
    const gateway = createGateway();
    const client = createClient();
    chatClient.send.mockReturnValue(of({ _id: "conv-1" }));

    await gateway.handleJoinConversation(client, { conversationId: "conv-1" });

    expect(chatClient.send).toHaveBeenCalledWith("getConversationById", {
      userId: "user-1",
      conversationId: "conv-1",
    });
    expect(client.join).toHaveBeenCalledWith("conversation:conv-1");
    expect(pipeline.set).toHaveBeenCalledWith(
      "chat:activeConv:conn:user-1:socket-1",
      "conv-1",
      "EX",
      60,
    );
    expect(client.emit).not.toHaveBeenCalledWith(
      "conversation.error",
      expect.anything(),
    );
  });

  it("rejects a conversation join when access verification fails", async () => {
    const gateway = createGateway();
    const client = createClient();
    chatClient.send.mockReturnValue(
      throwError(() => new Error("forbidden conversation")),
    );

    await gateway.handleJoinConversation(client, { conversationId: "conv-1" });

    expect(client.join).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith("conversation.error", {
      conversationId: "conv-1",
      message: "Forbidden conversation access",
    });
  });

  it("blocks typing events when the socket has no conversation access", async () => {
    const gateway = createGateway();
    const client = createClient();
    const emit = jest.fn();
    gateway.server = {
      to: jest.fn().mockReturnValue({ emit }),
    } as any;
    chatClient.send.mockReturnValue(
      throwError(() => new Error("forbidden conversation")),
    );

    await gateway.handleTypingStart(client, { conversationId: "conv-1" });

    expect(emit).not.toHaveBeenCalled();
  });

  it("publishes heartbeats to the presence events channel", async () => {
    const gateway = createGateway();
    const client = createClient();

    await gateway.handleHeartbeat(client);

    expect(presenceTracker.handleHeartbeat).toHaveBeenCalledWith(
      client,
      expect.any(Function),
    );
  });

  it("marks user online immediately on handleConnection", async () => {
    const gateway = createGateway();
    const client = createClient();

    await gateway.handleConnection(client);

    expect(client.join).toHaveBeenCalledWith("user:user-1");
    expect(presenceTracker.handleHeartbeat).toHaveBeenCalledWith(
      client,
      expect.any(Function),
    );
  });

  it("keeps socket connected on heartbeat when handshake tokenExp passed but session age is valid", async () => {
    const gateway = createGateway();
    const client = createClient();
    client.disconnect = jest.fn();
    client.data.tokenExp = Date.now() - 1000;
    client.data.lastVerifiedAt = Date.now() - 5 * 60 * 1000;

    await gateway.handleHeartbeat(client);

    expect(client.disconnect).not.toHaveBeenCalled();
    expect(presenceTracker.handleHeartbeat).toHaveBeenCalledWith(
      client,
      expect.any(Function),
    );
  });

  it("disconnects and emits auth.expired when session age exceeds max limit", async () => {
    const gateway = createGateway();
    const client = createClient();
    client.disconnect = jest.fn();
    client.data.lastVerifiedAt = Date.now() - 61 * 60 * 1000; // > 60m

    await gateway.handleHeartbeat(client);

    expect(client.emit).toHaveBeenCalledWith(
      "auth.expired",
      expect.any(Object),
    );
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(presenceTracker.handleHeartbeat).not.toHaveBeenCalled();
  });

  it("publishes a disconnect event when a socket disconnects", async () => {
    const gateway = createGateway();
    const client = createClient();
    client.data.activeConversationId = "conv-1";

    await gateway.handleDisconnect(client);

    expect(presenceTracker.handleDisconnect).toHaveBeenCalledWith(client);
    expect(pipeline.del).toHaveBeenCalledWith(
      "chat:activeConv:conn:user-1:socket-1",
    );
    expect(pipeline.srem).toHaveBeenCalledWith(
      "chat:activeConv:user:user-1:conv-1",
      "socket-1",
    );
  });
});
