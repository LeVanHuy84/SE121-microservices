import "reflect-metadata";
import { UserController } from "./user.controller";

describe("UserController", () => {
  it("delegates all TCP patterns and marks SELF relation for own profile", async () => {
    const userService = {
      create: jest.fn().mockResolvedValue({ id: "u1" }),
      findAll: jest.fn().mockResolvedValue([{ id: "u1" }]),
      findOne: jest.fn().mockResolvedValue({ id: "u1", firstName: "An" }),
      update: jest.fn().mockResolvedValue({ id: "u1" }),
      remove: jest.fn().mockResolvedValue(true),
      getUsersBatch: jest.fn().mockResolvedValue([]),
      searchUserIds: jest.fn().mockResolvedValue([]),
      getBaseUsersBatch: jest.fn().mockResolvedValue([]),
      getProfileRecommendationCandidates: jest.fn().mockResolvedValue([]),
    };
    const controller = new UserController(userService as any);

    await controller.create({} as any);
    await controller.findAll();
    const self = await controller.findOne({ userId: "u1", targetId: "u1" });
    expect(self).toMatchObject({ id: "u1", relation: { status: "SELF" } });
    const other = await controller.findOne({ userId: "u1", targetId: "u2" });
    expect(other).not.toHaveProperty("relation");
    await controller.update({ id: "u1", updateUserDto: {} as any });
    await controller.remove("u1");
    await controller.getUsersBatch(["u1"]);
    await controller.searchUserIds({ ids: ["u1"], search: "an", limit: 5 });
    await controller.getBaseUserBatch(["u1"]);
    await controller.getProfileRecommendationCandidates({
      userId: "u1",
      limit: 5,
    });

    expect(userService.getProfileRecommendationCandidates).toHaveBeenCalledWith(
      "u1",
      5,
    );
  });
});
