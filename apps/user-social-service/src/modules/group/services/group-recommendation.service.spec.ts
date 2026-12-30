import "reflect-metadata";
import { GroupRecommendationService } from "./group-recommendation.service";

describe("GroupRecommendationService", () => {
  it("returns empty results when inputs are invalid or empty", async () => {
    const db = { execute: jest.fn() };
    const service = new GroupRecommendationService(db as any);

    expect(await service.getCommonGroupCountsBatch("", ["u2"])).toEqual({});
    expect(await service.getCommonGroupCountsBatch("u1", [])).toEqual({});
    expect(await service.getCommonGroupCountsBatch("u1", ["u1"])).toEqual({});
    expect(await service.getCommonGroupNamesBatch("u1", [])).toEqual({});
    expect(await service.getGroupRecommendationCandidates("", 5)).toEqual([]);
    expect(await service.getGroupRecommendationCandidates("u1", 0)).toEqual([]);
    expect(db.execute).not.toHaveBeenCalled();
  });

  it("aggregates common group counts batch and initializes missing candidates to 0", async () => {
    const db = {
      execute: jest.fn().mockResolvedValue({
        rows: [{ candidateId: "u2", commonGroupCount: "3" }],
      }),
    };
    const service = new GroupRecommendationService(db as any);

    const result = await service.getCommonGroupCountsBatch("u1", [
      "u1",
      "u2",
      "u3",
      "u2",
    ]);
    expect(result).toEqual({ u2: 3, u3: 0 });
  });

  it("groups common group names with deduping and per-candidate limit", async () => {
    const db = {
      execute: jest.fn().mockResolvedValue({
        rows: [
          { candidateId: "u2", groupName: "Mindfulness", groupMembers: "100" },
          { candidateId: "u2", groupName: "Mindfulness", groupMembers: "100" },
          { candidateId: "u2", groupName: "Calm Living", groupMembers: "50" },
          { candidateId: "u2", groupName: "Overflow", groupMembers: "10" },
        ],
      }),
    };
    const service = new GroupRecommendationService(db as any);

    const result = await service.getCommonGroupNamesBatch(
      "u1",
      ["u2", "u3"],
      2,
    );
    expect(result).toEqual({ u2: ["Mindfulness", "Calm Living"], u3: [] });
  });

  it("returns ranked group recommendation candidates", async () => {
    const db = {
      execute: jest.fn().mockResolvedValue({
        rows: [
          { id: "u2", commonGroups: "4" },
          { id: "u3", commonGroups: "1" },
        ],
      }),
    };
    const service = new GroupRecommendationService(db as any);

    const result = await service.getGroupRecommendationCandidates("u1", 10);
    expect(result).toEqual([
      { id: "u2", commonGroups: 4 },
      { id: "u3", commonGroups: 1 },
    ]);
  });
});
