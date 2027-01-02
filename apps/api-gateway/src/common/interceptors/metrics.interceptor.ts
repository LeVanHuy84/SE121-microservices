import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from "@nestjs/common";
import { Observable } from "rxjs";
import { tap } from "rxjs/operators";
import { Counter, Histogram, register } from "prom-client";

export type TrafficClass = "core" | "ai" | "stream";

const AI_HEAVY_PREFIXES = [
  "/chatbot",
  "/assistant",
  "/media",
  "/upload",
  "/musics/analyze",
  "/music/analyze",
  "/ai",
];

const IGNORED_PATH_PREFIXES = ["/metrics", "/health", "/ready"];

// Reuse already-registered metrics so repeated imports in tests do not collide.
const httpRequestsTotal =
  (register.getSingleMetric("http_requests_total") as Counter<string>) ||
  new Counter({
    name: "http_requests_total",
    help: "Total number of HTTP requests",
    labelNames: ["method", "route", "status", "traffic_class"],
  });

const httpRequestDurationSeconds =
  (register.getSingleMetric(
    "http_request_duration_seconds",
  ) as Histogram<string>) ||
  new Histogram({
    name: "http_request_duration_seconds",
    help: "Duration of non-streaming HTTP requests in seconds",
    labelNames: ["method", "route", "status", "traffic_class"],
    // Include 0.2 and 0.3 to measure the 300ms core API SLA accurately.
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1, 2.5, 5, 10],
  });

const gatewaySseTtftSeconds =
  (register.getSingleMetric("gateway_sse_ttft_seconds") as Histogram<string>) ||
  new Histogram({
    name: "gateway_sse_ttft_seconds",
    help: "Time to first content chunk (TTFT) for SSE endpoints at the API Gateway",
    labelNames: ["route"],
    buckets: [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10],
  });

const gatewaySseDurationSeconds =
  (register.getSingleMetric(
    "gateway_sse_duration_seconds",
  ) as Histogram<string>) ||
  new Histogram({
    name: "gateway_sse_duration_seconds",
    help: "Total stream duration for SSE endpoints at the API Gateway",
    labelNames: ["route", "outcome"],
    buckets: [0.1, 0.25, 0.5, 1, 2, 3, 5, 8, 12, 20, 30],
  });

const gatewaySseErrorsTotal =
  (register.getSingleMetric("gateway_sse_errors_total") as Counter<string>) ||
  new Counter({
    name: "gateway_sse_errors_total",
    help: "Total stream errors emitted after SSE headers were committed",
    labelNames: ["route"],
  });

export function normalizeRouteLabel(req: {
  route?: { path?: unknown };
  baseUrl?: unknown;
  url?: unknown;
}): string {
  const rawRoutePath =
    typeof req.route?.path === "string" ? req.route.path : "";
  const baseUrl = typeof req.baseUrl === "string" ? req.baseUrl : "";
  if (rawRoutePath) {
    return baseUrl && !rawRoutePath.startsWith(baseUrl)
      ? `${baseUrl}${rawRoutePath}`
      : rawRoutePath;
  }
  if (typeof req.url === "string" && req.url.length > 0) {
    const pathOnly = req.url.split("?")[0] || "/";
    return pathOnly;
  }
  return "unknown";
}

export function isIgnoredMetricsPath(path: string): boolean {
  const normalized = path.toLowerCase().split("?")[0] || "/";
  return IGNORED_PATH_PREFIXES.some(
    (prefix) =>
      normalized === prefix ||
      normalized.startsWith(`${prefix}/`) ||
      normalized.endsWith(prefix),
  );
}

export function classifyTrafficClass(route: string): TrafficClass {
  const normalized = route.toLowerCase();
  if (normalized.includes("stream")) {
    return "stream";
  }
  if (AI_HEAVY_PREFIXES.some((prefix) => normalized.includes(prefix))) {
    return "ai";
  }
  return "core";
}

export function recordSseTtft(route: string, durationSeconds: number): void {
  try {
    gatewaySseTtftSeconds.labels(route).observe(Math.max(0, durationSeconds));
  } catch {
    // Prevent metrics failures from breaking streaming responses.
  }
}

export function recordSseDuration(
  route: string,
  durationSeconds: number,
  outcome: "complete" | "error" | "client_close",
): void {
  try {
    gatewaySseDurationSeconds
      .labels(route, outcome)
      .observe(Math.max(0, durationSeconds));
    if (outcome === "error") {
      gatewaySseErrorsTotal.labels(route).inc();
    }
  } catch {
    // Prevent metrics failures from breaking streaming responses.
  }
}

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const httpContext = context.switchToHttp();
    const req = httpContext.getRequest();
    const res = httpContext.getResponse();

    // Only track HTTP requests
    if (!req || !req.method) {
      return next.handle();
    }

    const candidatePath =
      typeof req.url === "string" ? req.url : String(req.route?.path || "");
    if (isIgnoredMetricsPath(candidatePath)) {
      return next.handle();
    }

    const startTime = process.hrtime();

    return next.handle().pipe(
      tap({
        next: () => this.recordMetrics(req, res, startTime),
        error: (err) => {
          // Track errors with the actual HTTP status mapped by GatewayExceptionsFilter.
          const status =
            (typeof err?.getStatus === "function"
              ? err.getStatus()
              : undefined) ||
            err?.status ||
            err?.statusCode ||
            err?.error?.statusCode ||
            err?.error?.status ||
            500;
          this.recordMetrics(req, { statusCode: status }, startTime);
        },
      }),
    );
  }

  private recordMetrics(req: any, res: any, startTime: [number, number]) {
    const diff = process.hrtime(startTime);
    const duration = diff[0] + diff[1] / 1e9;
    const status = res.statusCode || 200;
    const method = req.method;
    const route = normalizeRouteLabel(req);
    const trafficClass = classifyTrafficClass(route);

    try {
      httpRequestsTotal
        .labels(method, route, String(status), trafficClass)
        .inc();

      // SSE handlers return immediately after subscribing; measure their real
      // TTFT and lifetime via gateway_sse_* metrics instead of setup duration.
      if (trafficClass !== "stream") {
        httpRequestDurationSeconds
          .labels(method, route, String(status), trafficClass)
          .observe(duration);
      }
    } catch {
      // Prevent failure in metrics recording from breaking the actual request
    }
  }
}
