import "reflect-metadata";
import { of } from "rxjs";
import { SearchController } from "./search.controller";

describe("SearchController", () => {
  let searchClient: any;
  let postClient: any;
  let controller: SearchController;

  beforeEach(() => {
    searchClient = { send: jest.fn() };
    postClient = { send: jest.fn() };
    controller = new SearchController(searchClient, postClient);
  });

  it("checks health and delegates post, group, and user searches", async () => {
    expect(controller.checkHealth()).toBe("check");

    searchClient.send.mockReturnValueOnce(
      of({ postIds: ["p1"], nextCursor: "c1", hasNextPage: true }),
    );
    postClient.send.mockReturnValueOnce(of([{ id: "p1" }]));
    const postsRes = await controller.searchPosts("u1", { query: "hi" } as any);
    expect(postsRes).toEqual({
      data: [{ id: "p1" }],
      nextCursor: "c1",
      hasNextPage: true,
    });

    searchClient.send.mockReturnValueOnce(of({ data: [{ id: "g1" }] }));
    expect(await controller.searchGroups({ query: "g" } as any)).toEqual({
      data: [{ id: "g1" }],
    });

    searchClient.send.mockReturnValueOnce(of({ data: [{ id: "u2" }] }));
    expect(await controller.searchUsers({ query: "u" } as any)).toEqual({
      data: [{ id: "u2" }],
    });
  });
});
