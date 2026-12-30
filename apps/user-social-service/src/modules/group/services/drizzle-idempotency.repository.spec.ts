import "reflect-metadata";
import { DrizzleIdempotencyRepository } from "./drizzle-idempotency.repository";

describe("DrizzleIdempotencyRepository", () => {
  it("handles STARTED, DONE, BUSY, isDone, markDone, and rethrows unknown errors", async () => {
    const db = {
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockResolvedValue(undefined),
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
    };
    const repo = new DrizzleIdempotencyRepository(db as any);

    expect(await repo.tryStart({ eventId: "e1" } as any)).toBe("STARTED");

    db.values.mockRejectedValueOnce({ code: "23505" });
    db.limit.mockResolvedValueOnce([{ eventId: "e1", done: true }]);
    expect(await repo.tryStart({ eventId: "e1" } as any)).toBe("DONE");

    db.values.mockRejectedValueOnce({ code: "23505" });
    db.limit.mockResolvedValueOnce([{ eventId: "e1", done: false }]);
    expect(await repo.tryStart({ eventId: "e1" } as any)).toBe("BUSY");

    db.values.mockRejectedValueOnce(new Error("boom"));
    await expect(repo.tryStart({ eventId: "e1" } as any)).rejects.toThrow(
      "boom",
    );

    db.limit.mockResolvedValueOnce([{ eventId: "e1", done: true }]);
    expect(await repo.isDone({ eventId: "e1" } as any)).toBe(true);

    await repo.markDone({ eventId: "e1" } as any);
    expect(db.update).toHaveBeenCalled();
  });
});
