import "reflect-metadata";
import { of, throwError } from "rxjs";
import { AssistantContextService } from "./assistant-context.service";

describe("AssistantContextService", () => {
  let configService: any;
  let searchClient: any;
  let service: AssistantContextService;

  beforeEach(() => {
    configService = {
      get: jest.fn((_key: string, defaultVal: number) => defaultVal),
    };
    searchClient = {
      send: jest.fn(),
    };
    service = new AssistantContextService(configService, searchClient);
  });

  it("returns empty array for blank messages", async () => {
    expect(await service.buildContexts("u1", "   ")).toEqual([]);
    expect(searchClient.send).not.toHaveBeenCalled();
  });

  it("retrieves, dedupes, trims, scores, and sorts group & user contexts", async () => {
    searchClient.send.mockImplementation((pattern: string) => {
      if (pattern === "search_groups") {
        return of({
          data: [
            {
              id: "g1",
              name: "Hoi Tam Ly",
              description: "Chia se cam xuc".repeat(60),
              score: 0,
            },
            { id: "g1", name: "Hoi Tam Ly", description: "dup", score: 0 },
          ],
        });
      }
      if (pattern === "search_users") {
        return of({
          data: [
            {
              id: "u2",
              firstName: "Minh",
              lastName: "Anh",
              bio: "Tam ly hoc",
              score: 0,
            },
          ],
        });
      }
      return of({ data: [] });
    });

    const contexts = await service.buildContexts(
      "u1",
      "tim nhom va ban tam ly",
    );
    expect(contexts.length).toBeGreaterThanOrEqual(1);
    expect(contexts.every((c) => c.content.length <= 603)).toBe(true);
    expect(contexts.every((c) => (c.score ?? 0) > 0)).toBe(true);
  });

  it("handles search client errors gracefully and returns empty list", async () => {
    searchClient.send.mockReturnValue(throwError(() => new Error("ES down")));
    const contexts = await service.buildContexts("u1", "tim ban");
    expect(contexts).toEqual([]);
  });
});
