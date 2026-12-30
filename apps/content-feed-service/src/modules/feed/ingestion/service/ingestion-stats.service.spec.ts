import "reflect-metadata";
import { ReactionType, StatsEventType, TargetType } from "@repo/dtos";
import { StatsIngestionService } from "./ingestion-stats.service";

describe("StatsIngestionService", () => {
  it("updates redis engagement counters and Mongo snapshots for POST and SHARE", async () => {
    const pipeline = {
      hincrby: jest.fn().mockReturnThis(),
      sadd: jest.fn().mockReturnThis(),
      hset: jest.fn().mockReturnThis(),
      expire: jest.fn().mockReturnThis(),
      exec: jest.fn().mockResolvedValue([]),
    };
    const redis = { pipeline: jest.fn().mockReturnValue(pipeline) };
    const postModel = { updateOne: jest.fn().mockResolvedValue({}) };
    const shareModel = { updateOne: jest.fn().mockResolvedValue({}) };
    const service = new StatsIngestionService(
      redis as any,
      postModel as any,
      shareModel as any,
    );

    await service.processStatsBatch({
      timestamp: 1000,
      stats: [
        {
          targetType: TargetType.POST,
          targetId: "p1",
          isTrendingCandidate: true,
          deltas: [
            {
              type: StatsEventType.REACTION,
              reactionType: ReactionType.LIKE,
              delta: 2,
            },
            { type: StatsEventType.COMMENT, delta: 1 },
            { type: StatsEventType.SHARE, delta: 1 },
          ],
        },
        {
          targetType: TargetType.SHARE,
          targetId: "s1",
          isTrendingCandidate: false,
          deltas: [{ type: StatsEventType.COMMENT, delta: 1 }],
        },
        {
          targetType: TargetType.POST,
          targetId: "p2",
          isTrendingCandidate: false,
          deltas: [],
        },
      ],
    });

    expect(pipeline.hincrby).toHaveBeenCalledTimes(3);
    expect(pipeline.sadd).toHaveBeenCalledWith("post:dirty", "p1");
    expect(postModel.updateOne).toHaveBeenCalledWith(
      { postId: "p1" },
      {
        $inc: {
          "stats.likes": 2,
          "stats.reactions": 2,
          "stats.comments": 1,
          "stats.shares": 1,
        },
      },
      { session: undefined },
    );
    expect(shareModel.updateOne).toHaveBeenCalledWith(
      { shareId: "s1" },
      { $inc: { "stats.comments": 1 } },
      { session: undefined },
    );
  });
});
