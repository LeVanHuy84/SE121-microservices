import { of, throwError } from "rxjs";
import { ClerkWebhookService } from "./clerk-webhook.service";

describe("ClerkWebhookService", () => {
  let userClient: any;
  let notificationClient: any;
  let service: ClerkWebhookService;

  beforeEach(() => {
    userClient = { send: jest.fn() };
    notificationClient = { send: jest.fn() };
    service = new ClerkWebhookService(userClient, notificationClient);
  });

  it("syncs user created event using primary email", async () => {
    userClient.send.mockReturnValue(of({ ok: true }));
    await service.handleUserCreated({
      id: "user_1",
      primary_email_address_id: "e2",
      email_addresses: [
        { id: "e1", email_address: "first@example.com" },
        { id: "e2", email_address: "primary@example.com" },
      ],
      first_name: "An",
      last_name: "Nguyen",
      image_url: "https://img/a.png",
      public_metadata: { role: "USER" },
    });

    expect(userClient.send).toHaveBeenCalledWith("createUser", {
      id: "user_1",
      email: "primary@example.com",
      firstName: "An",
      lastName: "Nguyen",
      avatarUrl: "https://img/a.png",
      role: "USER",
    });
  });

  it("skips user created when missing id or email", async () => {
    await service.handleUserCreated({ id: "user_1", email_addresses: [] });
    await service.handleUserCreated({
      email_addresses: [{ email_address: "a@b.com" }],
    });
    expect(userClient.send).not.toHaveBeenCalled();
  });

  it("handles duplicate user error gracefully on create", async () => {
    userClient.send.mockReturnValue(
      throwError(() => new Error("duplicate key value 23505")),
    );
    await expect(
      service.handleUserCreated({
        id: "user_1",
        email_addresses: [{ email_address: "a@b.com" }],
      }),
    ).resolves.toBeUndefined();
  });

  it("syncs user updated fields and skips empty updates", async () => {
    await service.handleUserUpdated({ id: "user_1" });
    await service.handleUserUpdated({});
    expect(userClient.send).not.toHaveBeenCalled();

    userClient.send.mockReturnValue(of({ ok: true }));
    await service.handleUserUpdated({
      id: "user_1",
      first_name: "Binh",
      image_url: "https://img/b.png",
    });
    expect(userClient.send).toHaveBeenCalledWith("updateUser", {
      id: "user_1",
      updateUserDto: {
        firstName: "Binh",
        avatarUrl: "https://img/b.png",
      },
    });
  });

  it("handles session ended and user deleted cleanup", async () => {
    await service.handleSessionEnded({});
    await service.handleSessionEnded({ user_id: "user_1" });

    await service.handleUserDeleted({});
    expect(notificationClient.send).not.toHaveBeenCalled();

    notificationClient.send.mockReturnValue(of({ ok: true }));
    await service.handleUserDeleted({ id: "user_1" });
    expect(notificationClient.send).toHaveBeenCalledWith(
      "remove_all_user_tokens",
      "user_1",
    );
    expect(notificationClient.send).toHaveBeenCalledWith(
      "delete_all_notifications",
      "user_1",
    );
  });
});
