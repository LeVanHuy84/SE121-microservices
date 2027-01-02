import { CallHandler, ExecutionContext } from "@nestjs/common";
import { of, throwError, firstValueFrom } from "rxjs";
import { register } from "prom-client";
import {
  MetricsInterceptor,
  classifyTrafficClass,
  isIgnoredMetricsPath,
  normalizeRouteLabel,
} from "./metrics.interceptor";

describe("MetricsInterceptor", () => {
  const createContext = (req: Record<string, any>, res: Record<string, any>) =>
    ({
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    }) as unknown as ExecutionContext;

  const createNext = (value: unknown = { ok: true }): CallHandler => ({
    handle: () => of(value),
  });

  beforeEach(() => {
    register.resetMetrics();
  });

  it("classifies core, ai, and stream traffic accurately", () => {
    expect(classifyTrafficClass("/api/v1/posts/:id")).toBe("core");
    expect(classifyTrafficClass("/api/v1/assistant/respond")).toBe("ai");
    expect(classifyTrafficClass("/api/v1/musics/analyze")).toBe("ai");
    expect(classifyTrafficClass("/api/v1/assistant/respond-stream")).toBe(
      "stream",
    );
    expect(classifyTrafficClass("/api/v1/assistant/messages-stream")).toBe(
      "stream",
    );
  });

  it("ignores scrape and health endpoints", () => {
    expect(isIgnoredMetricsPath("/metrics")).toBe(true);
    expect(isIgnoredMetricsPath("/api/v1/health")).toBe(true);
    expect(isIgnoredMetricsPath("/ready")).toBe(true);
    expect(isIgnoredMetricsPath("/api/v1/posts")).toBe(false);
  });

  it("normalizes route labels without query strings", () => {
    expect(
      normalizeRouteLabel({
        baseUrl: "/api/v1/users",
        route: { path: "/:id" },
        url: "/api/v1/users/123?foo=bar",
      }),
    ).toBe("/api/v1/users/:id");

    expect(
      normalizeRouteLabel({
        url: "/api/v1/unknown-path?token=secret",
      }),
    ).toBe("/api/v1/unknown-path");
  });

  it("skips recording metrics for /metrics and records core duration with 0.3s bucket", async () => {
    const interceptor = new MetricsInterceptor();

    await firstValueFrom(
      interceptor.intercept(
        createContext({ method: "GET", url: "/metrics" }, { statusCode: 200 }),
        createNext(),
      ),
    );
    let output = await register.metrics();
    expect(output).not.toContain('route="/metrics"');

    await firstValueFrom(
      interceptor.intercept(
        createContext(
          {
            method: "GET",
            baseUrl: "/api/v1/posts",
            route: { path: "/:id" },
            url: "/api/v1/posts/abc",
          },
          { statusCode: 200 },
        ),
        createNext(),
      ),
    );
    output = await register.metrics();
    expect(output).toContain('traffic_class="core"');
    expect(output).toContain('le="0.3"');
  });

  it("counts SSE requests without polluting http_request_duration_seconds", async () => {
    const interceptor = new MetricsInterceptor();

    await firstValueFrom(
      interceptor.intercept(
        createContext(
          {
            method: "POST",
            baseUrl: "/api/v1/assistant",
            route: { path: "/respond-stream" },
            url: "/api/v1/assistant/respond-stream",
          },
          { statusCode: 200 },
        ),
        createNext(),
      ),
    );

    const output = await register.metrics();
    expect(output).toContain(
      'http_requests_total{method="POST",route="/api/v1/assistant/respond-stream",status="200",traffic_class="stream"} 1',
    );
    expect(output).not.toContain(
      'http_request_duration_seconds_count{method="POST",route="/api/v1/assistant/respond-stream"',
    );
  });

  it("records downstream RPC error.statusCode instead of falling back to 500", async () => {
    const interceptor = new MetricsInterceptor();

    await expect(
      firstValueFrom(
        interceptor.intercept(
          createContext(
            {
              method: "GET",
              baseUrl: "/api/v1/posts",
              route: { path: "/:id" },
              url: "/api/v1/posts/abc",
            },
            { statusCode: 200 },
          ),
          {
            handle: () =>
              throwError(() => ({
                error: { statusCode: 403, message: "Forbidden: Private post" },
              })),
          },
        ),
      ),
    ).rejects.toMatchObject({
      error: { statusCode: 403 },
    });

    const output = await register.metrics();
    expect(output).toContain(
      'http_requests_total{method="GET",route="/api/v1/posts/:id",status="403",traffic_class="core"} 1',
    );
    expect(output).not.toContain('status="500"');
  });
});
