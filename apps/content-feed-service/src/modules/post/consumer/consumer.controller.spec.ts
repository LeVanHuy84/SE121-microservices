import "reflect-metadata";
jest.mock("../../feed/consumer/consumer.service", () => ({
  ConsumerService: class ConsumerService {},
}));
import { ConsumerController } from "./consumer.controller";

describe("Post ConsumerController", () => {
  it("handles ANALYSIS_RESULT and TEST_FAULT events", async () => {
    const consumerService = {
      handleEmotionResult: jest.fn().mockResolvedValue(undefined),
    };
    const feedConsumerService = {
      handleAnalysisResult: jest.fn().mockResolvedValue(undefined),
    };
    const consumerHelper = {
      handleWithTypeOrm: jest.fn(async ({ handler }: any) => handler({})),
    };
    const controller = new ConsumerController(
      consumerService as any,
      consumerHelper as any,
      feedConsumerService as any,
    );
    const ctx = {
      getTopic: () => "analysis-result-events",
      getPartition: () => 0,
      getMessage: () => ({ key: Buffer.from("k1"), offset: "1" }),
    } as any;

    await controller.handleAnalysisEvents(
      { payload: { targetId: "p1" } } as any,
      ctx,
    );
    await controller.handleTestFault({ eventId: "evt-1" }, ctx);

    expect(consumerService.handleEmotionResult).toHaveBeenCalledWith(
      { targetId: "p1" },
      {},
    );
    expect(feedConsumerService.handleAnalysisResult).toHaveBeenCalled();
  });
});
