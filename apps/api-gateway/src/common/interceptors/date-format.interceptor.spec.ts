import "reflect-metadata";
import { of, firstValueFrom } from "rxjs";
import { DateFormatInterceptor } from "./date-format.interceptor";

describe("DateFormatInterceptor", () => {
  const interceptor = new DateFormatInterceptor();

  it("returns falsy data unchanged", async () => {
    const out = await firstValueFrom(
      interceptor.intercept({} as any, { handle: () => of(null) }),
    );
    expect(out).toBeNull();
  });

  it("formats ISO date strings to Asia/Ho_Chi_Minh while preserving nextCursor", async () => {
    const iso = "2026-12-30T00:00:00.000Z";
    const out = await firstValueFrom(
      interceptor.intercept({} as any, {
        handle: () => of({ createdAt: iso, nextCursor: iso, label: "ok" }),
      }),
    );
    expect(out.createdAt).toBe("2026/12/30 07:00:00");
    expect(out.nextCursor).toBe(iso);
    expect(out.label).toBe("ok");
  });
});
