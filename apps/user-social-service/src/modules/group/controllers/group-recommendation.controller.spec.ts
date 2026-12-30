import "reflect-metadata";
import { GroupRecommendationController } from "./group-recommendation.controller";

describe("GroupRecommendationController", () => {
  it("delegates all group recommendation TCP patterns", async () => {
    const svc = {
      getCommonGroupCountsBatch: jest.fn().mockResolvedValue({ u2: 1 }),
      getCommonGroupNamesBatch: jest.fn().mockResolvedValue({ u2: ["Calm"] }),
      getGroupRecommendationCandidates: jest.fn().mockResolvedValue([]),
    };
    const controller = new GroupRecommendationController(svc as any);

    await controller.getCommonGroupCountsBatch({
      userId: "u1",
      candidateIds: ["u2"],
    });
    await controller.getCommonGroupNamesBatch({
      userId: "u1",
      candidateIds: ["u2"],
      limitPerCandidate: 2,
    });
    await controller.getGroupRecommendationCandidates({
      userId: "u1",
      limit: 5,
    });

    expect(svc.getCommonGroupCountsBatch).toHaveBeenCalledWith("u1", ["u2"]);
    expect(svc.getCommonGroupNamesBatch).toHaveBeenCalledWith("u1", ["u2"], 2);
    expect(svc.getGroupRecommendationCandidates).toHaveBeenCalledWith("u1", 5);
  });
});
