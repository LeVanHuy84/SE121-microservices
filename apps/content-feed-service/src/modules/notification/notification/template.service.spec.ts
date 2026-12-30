import "reflect-metadata";
import { TemplateService } from "./template.service";

describe("TemplateService", () => {
  const service = new TemplateService();

  it("renders known notification templates accurately", () => {
    const reaction = service.renderTemplate("reaction", {
      actorName: "An",
      content: "Hello world",
      targetId: "p1",
      targetType: "POST",
    } as any);
    expect(reaction.title).toBe("Tương tác mới");
    expect(reaction.body).toContain("An");
    expect(reaction.data.targetId).toBe("p1");

    expect(
      service.render("comment", { actorName: "Binh", content: "Nice" } as any),
    ).toContain("Binh");
    expect(
      service.render("reply_comment", { content: "Thanks" } as any),
    ).toContain("Ai đó");
    expect(
      service.render("share", { actorName: "Chi", content: "Post" } as any),
    ).toContain("Chi");
    expect(service.render("follow", { actorName: "Dung" } as any)).toContain(
      "theo dõi",
    );
    expect(
      service.render("friendship_request", { actorName: "Em" } as any),
    ).toContain("kết bạn");
    expect(
      service.render("friendship_accept", { actorName: "Em" } as any),
    ).toContain("chấp nhận");
    expect(
      service.render("group_noti", {
        actorName: "Calm",
        content: "New post",
      } as any),
    ).toContain("Nhóm Calm");
    expect(service.render("group_invite", { content: "Join us" } as any)).toBe(
      "Join us",
    );
    expect(service.render("content_warning", {} as any)).toContain("quy chuẩn");
    expect(service.render("content_blocked", {} as any)).toContain("ẩn");
    expect(service.render("content_support", {} as any)).toContain("hỗ trợ");
    expect(
      service.render("resolve_content", { content: "spam" } as any),
    ).toContain("spam");
    expect(
      service
        .render("base_noti", { content: "a".repeat(150) } as any)
        .endsWith("..."),
    ).toBe(true);
  });

  it("renders proactive intervention crisis and non-crisis variants plus default fallback", () => {
    const crisis = service.renderTemplate("proactive_intervention", {
      metadata: { riskLevel: "CRISIS" },
    } as any);
    expect(crisis.title).toContain("khẩn cấp");

    const fallback = service.renderTemplate("custom_event_type", {} as any);
    expect(fallback.title).toBe("Custom Event Type");
    expect(fallback.body).toBe("Bạn có thông báo mới");
  });
});
