import "reflect-metadata";
import { PolicyType } from "@repo/dtos";
import { PolicyService } from "./policy.service";

describe("PolicyService", () => {
  it("returns policy status with acceptedAt and nulls", async () => {
    const acceptedDate = new Date("2026-01-01T00:00:00.000Z");
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest
        .fn()
        .mockResolvedValue([
          { type: PolicyType.TERMS, acceptedAt: acceptedDate },
        ]),
    };
    const service = new PolicyService(db as any);

    const status = await service.status("u1");
    const terms = status.policies.find((p) => p.type === PolicyType.TERMS);
    const privacy = status.policies.find((p) => p.type === PolicyType.PRIVACY);
    expect(terms?.acceptedAt).toBe(acceptedDate.toISOString());
    expect(privacy?.acceptedAt).toBeNull();
  });

  it("handles version_changed, profile_pending, and accepted outcomes", async () => {
    const whereSelect = jest.fn().mockResolvedValue([]);
    const tx = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      for: jest.fn().mockResolvedValue([]),
      insert: jest.fn().mockReturnThis(),
      values: jest.fn().mockReturnThis(),
      onConflictDoNothing: jest.fn().mockResolvedValue(undefined),
    };
    const db = {
      select: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: whereSelect,
      transaction: jest.fn((cb: any) => cb(tx)),
    };
    const service = new PolicyService(db as any);

    const changed = await service.accept("u1", [
      { type: PolicyType.TERMS, version: "0.9" },
    ]);
    expect(changed.outcome).toBe("version_changed");

    const pending = await service.accept("u1", [
      { type: PolicyType.TERMS, version: "1.0" },
    ]);
    expect(pending.outcome).toBe("profile_pending");

    tx.for.mockResolvedValueOnce([{ id: "u1" }]);
    const accepted = await service.accept("u1", [
      { type: PolicyType.PRIVACY, version: "1.0" },
      { type: PolicyType.TERMS, version: "1.0" },
    ]);
    expect(accepted.outcome).toBe("accepted");
    expect(tx.insert).toHaveBeenCalled();
  });
});
